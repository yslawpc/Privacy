#!/usr/bin/env python3
"""
Law Firm Practice Management System
-----------------------------------
A zero-dependency practice management application built on the Python standard
library. It exposes a small JSON REST API backed by SQLite and serves a
single-page vanilla-JS frontend from the ``static`` directory.

Run it with::

    python3 app.py

then open http://localhost:8000 in a browser.

Core areas covered:
  * Clients        - contacts the firm represents
  * Matters        - legal cases/engagements tied to a client
  * Time entries   - billable/non-billable work logged against a matter
  * Documents      - notes and document records attached to matters
  * Invoices       - generated from uninvoiced billable time entries
  * Dashboard      - roll-up statistics across the whole firm
"""

import json
import os
import re
import sqlite3
import sys
from datetime import date, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
DB_PATH = os.environ.get("PMS_DB", os.path.join(BASE_DIR, "practice.db"))
HOST = os.environ.get("PMS_HOST", "0.0.0.0")
PORT = int(os.environ.get("PMS_PORT", "8000"))

# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS clients (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    company      TEXT,
    email        TEXT,
    phone        TEXT,
    address      TEXT,
    notes        TEXT,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS matters (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id     INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    matter_number TEXT,
    title         TEXT NOT NULL,
    practice_area TEXT,
    status        TEXT NOT NULL DEFAULT 'open',
    description   TEXT,
    billing_rate  REAL NOT NULL DEFAULT 0,
    opened_date   TEXT,
    closed_date   TEXT,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS time_entries (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    matter_id    INTEGER NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
    entry_date   TEXT NOT NULL,
    hours        REAL NOT NULL,
    description  TEXT,
    billable     INTEGER NOT NULL DEFAULT 1,
    rate         REAL NOT NULL DEFAULT 0,
    invoice_id   INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    matter_id    INTEGER REFERENCES matters(id) ON DELETE CASCADE,
    client_id    INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    title        TEXT NOT NULL,
    doc_type     TEXT,
    filename     TEXT,
    content      TEXT,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id      INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    matter_id      INTEGER REFERENCES matters(id) ON DELETE SET NULL,
    invoice_number TEXT,
    issue_date     TEXT NOT NULL,
    due_date       TEXT,
    total          REAL NOT NULL DEFAULT 0,
    status         TEXT NOT NULL DEFAULT 'unpaid',
    notes          TEXT,
    created_at     TEXT NOT NULL
);
"""


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    conn = get_conn()
    conn.executescript(SCHEMA)
    conn.commit()
    conn.close()


def now_iso():
    return datetime.now().replace(microsecond=0).isoformat(sep=" ")


def today_iso():
    return date.today().isoformat()


# ---------------------------------------------------------------------------
# API errors
# ---------------------------------------------------------------------------

class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def require(data, *fields):
    for f in fields:
        val = data.get(f)
        if val is None or (isinstance(val, str) and val.strip() == ""):
            raise ApiError(400, f"Field '{f}' is required")


def to_float(value, default=0.0):
    if value is None or value == "":
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        raise ApiError(400, f"'{value}' is not a valid number")


# ---------------------------------------------------------------------------
# Resource handlers
# ---------------------------------------------------------------------------

def row_to_dict(row):
    return dict(row) if row is not None else None


def rows_to_list(rows):
    return [dict(r) for r in rows]


# --- Clients ---------------------------------------------------------------

def list_clients(conn, params):
    q = (params.get("q") or "").strip()
    sql = "SELECT * FROM clients"
    args = []
    if q:
        sql += " WHERE name LIKE ? OR company LIKE ? OR email LIKE ?"
        like = f"%{q}%"
        args = [like, like, like]
    sql += " ORDER BY name COLLATE NOCASE"
    clients = rows_to_list(conn.execute(sql, args).fetchall())
    # Attach a matter count for convenience.
    for c in clients:
        c["matter_count"] = conn.execute(
            "SELECT COUNT(*) FROM matters WHERE client_id = ?", (c["id"],)
        ).fetchone()[0]
    return clients


def get_client(conn, cid):
    row = conn.execute("SELECT * FROM clients WHERE id = ?", (cid,)).fetchone()
    if row is None:
        raise ApiError(404, "Client not found")
    client = dict(row)
    client["matters"] = rows_to_list(
        conn.execute(
            "SELECT * FROM matters WHERE client_id = ? ORDER BY created_at DESC",
            (cid,),
        ).fetchall()
    )
    return client


def create_client(conn, data):
    require(data, "name")
    cur = conn.execute(
        """INSERT INTO clients (name, company, email, phone, address, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            data["name"].strip(),
            (data.get("company") or "").strip(),
            (data.get("email") or "").strip(),
            (data.get("phone") or "").strip(),
            (data.get("address") or "").strip(),
            (data.get("notes") or "").strip(),
            now_iso(),
        ),
    )
    conn.commit()
    return get_client(conn, cur.lastrowid)


def update_client(conn, cid, data):
    get_client(conn, cid)  # ensure exists
    require(data, "name")
    conn.execute(
        """UPDATE clients SET name=?, company=?, email=?, phone=?, address=?, notes=?
           WHERE id=?""",
        (
            data["name"].strip(),
            (data.get("company") or "").strip(),
            (data.get("email") or "").strip(),
            (data.get("phone") or "").strip(),
            (data.get("address") or "").strip(),
            (data.get("notes") or "").strip(),
            cid,
        ),
    )
    conn.commit()
    return get_client(conn, cid)


def delete_client(conn, cid):
    get_client(conn, cid)
    conn.execute("DELETE FROM clients WHERE id = ?", (cid,))
    conn.commit()
    return {"deleted": cid}


# --- Matters ---------------------------------------------------------------

VALID_MATTER_STATUS = {"open", "pending", "closed"}


def _matter_with_client(conn, row):
    m = dict(row)
    client = conn.execute(
        "SELECT name, company FROM clients WHERE id = ?", (m["client_id"],)
    ).fetchone()
    m["client_name"] = client["name"] if client else None
    m["client_company"] = client["company"] if client else None
    return m


def list_matters(conn, params):
    clauses = []
    args = []
    if params.get("client_id"):
        clauses.append("client_id = ?")
        args.append(int(params["client_id"]))
    if params.get("status"):
        clauses.append("status = ?")
        args.append(params["status"])
    q = (params.get("q") or "").strip()
    if q:
        clauses.append("(title LIKE ? OR matter_number LIKE ? OR practice_area LIKE ?)")
        like = f"%{q}%"
        args += [like, like, like]
    sql = "SELECT * FROM matters"
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY created_at DESC"
    rows = conn.execute(sql, args).fetchall()
    return [_matter_with_client(conn, r) for r in rows]


def get_matter(conn, mid):
    row = conn.execute("SELECT * FROM matters WHERE id = ?", (mid,)).fetchone()
    if row is None:
        raise ApiError(404, "Matter not found")
    matter = _matter_with_client(conn, row)
    entries = rows_to_list(
        conn.execute(
            "SELECT * FROM time_entries WHERE matter_id = ? ORDER BY entry_date DESC, id DESC",
            (mid,),
        ).fetchall()
    )
    matter["time_entries"] = entries
    matter["documents"] = rows_to_list(
        conn.execute(
            "SELECT * FROM documents WHERE matter_id = ? ORDER BY created_at DESC",
            (mid,),
        ).fetchall()
    )
    matter["total_hours"] = round(sum(e["hours"] for e in entries), 2)
    matter["billable_amount"] = round(
        sum(e["hours"] * e["rate"] for e in entries if e["billable"]), 2
    )
    matter["unbilled_amount"] = round(
        sum(
            e["hours"] * e["rate"]
            for e in entries
            if e["billable"] and not e["invoice_id"]
        ),
        2,
    )
    return matter


def create_matter(conn, data):
    require(data, "client_id", "title")
    cid = int(data["client_id"])
    if conn.execute("SELECT 1 FROM clients WHERE id = ?", (cid,)).fetchone() is None:
        raise ApiError(400, "client_id does not reference an existing client")
    status = (data.get("status") or "open").strip()
    if status not in VALID_MATTER_STATUS:
        raise ApiError(400, f"status must be one of {sorted(VALID_MATTER_STATUS)}")
    cur = conn.execute(
        """INSERT INTO matters
           (client_id, matter_number, title, practice_area, status, description,
            billing_rate, opened_date, closed_date, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            cid,
            (data.get("matter_number") or "").strip(),
            data["title"].strip(),
            (data.get("practice_area") or "").strip(),
            status,
            (data.get("description") or "").strip(),
            to_float(data.get("billing_rate")),
            (data.get("opened_date") or today_iso()),
            (data.get("closed_date") or None),
            now_iso(),
        ),
    )
    conn.commit()
    return get_matter(conn, cur.lastrowid)


def update_matter(conn, mid, data):
    existing = get_matter(conn, mid)
    require(data, "title")
    status = (data.get("status") or existing["status"]).strip()
    if status not in VALID_MATTER_STATUS:
        raise ApiError(400, f"status must be one of {sorted(VALID_MATTER_STATUS)}")
    # Auto-stamp a closed date when transitioning to closed.
    closed_date = data.get("closed_date")
    if status == "closed" and not closed_date and not existing.get("closed_date"):
        closed_date = today_iso()
    if status != "closed":
        closed_date = None
    conn.execute(
        """UPDATE matters SET matter_number=?, title=?, practice_area=?, status=?,
           description=?, billing_rate=?, opened_date=?, closed_date=? WHERE id=?""",
        (
            (data.get("matter_number") or "").strip(),
            data["title"].strip(),
            (data.get("practice_area") or "").strip(),
            status,
            (data.get("description") or "").strip(),
            to_float(data.get("billing_rate"), existing["billing_rate"]),
            (data.get("opened_date") or existing["opened_date"]),
            closed_date,
            mid,
        ),
    )
    conn.commit()
    return get_matter(conn, mid)


def delete_matter(conn, mid):
    get_matter(conn, mid)
    conn.execute("DELETE FROM matters WHERE id = ?", (mid,))
    conn.commit()
    return {"deleted": mid}


# --- Time entries ----------------------------------------------------------

def list_time_entries(conn, params):
    clauses = []
    args = []
    if params.get("matter_id"):
        clauses.append("t.matter_id = ?")
        args.append(int(params["matter_id"]))
    if params.get("uninvoiced"):
        clauses.append("t.invoice_id IS NULL")
    sql = (
        "SELECT t.*, m.title AS matter_title, c.name AS client_name "
        "FROM time_entries t "
        "JOIN matters m ON m.id = t.matter_id "
        "JOIN clients c ON c.id = m.client_id"
    )
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY t.entry_date DESC, t.id DESC"
    return rows_to_list(conn.execute(sql, args).fetchall())


def create_time_entry(conn, data):
    require(data, "matter_id", "hours")
    mid = int(data["matter_id"])
    matter = conn.execute("SELECT * FROM matters WHERE id = ?", (mid,)).fetchone()
    if matter is None:
        raise ApiError(400, "matter_id does not reference an existing matter")
    hours = to_float(data.get("hours"))
    if hours <= 0:
        raise ApiError(400, "hours must be greater than 0")
    # Default the rate to the matter's billing rate when not supplied.
    rate = to_float(data.get("rate"), matter["billing_rate"])
    billable = 1 if data.get("billable", True) else 0
    cur = conn.execute(
        """INSERT INTO time_entries
           (matter_id, entry_date, hours, description, billable, rate, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            mid,
            (data.get("entry_date") or today_iso()),
            hours,
            (data.get("description") or "").strip(),
            billable,
            rate,
            now_iso(),
        ),
    )
    conn.commit()
    return row_to_dict(
        conn.execute("SELECT * FROM time_entries WHERE id = ?", (cur.lastrowid,)).fetchone()
    )


def update_time_entry(conn, tid, data):
    row = conn.execute("SELECT * FROM time_entries WHERE id = ?", (tid,)).fetchone()
    if row is None:
        raise ApiError(404, "Time entry not found")
    if row["invoice_id"]:
        raise ApiError(400, "Cannot edit a time entry that has been invoiced")
    hours = to_float(data.get("hours"), row["hours"])
    if hours <= 0:
        raise ApiError(400, "hours must be greater than 0")
    conn.execute(
        """UPDATE time_entries SET entry_date=?, hours=?, description=?, billable=?, rate=?
           WHERE id=?""",
        (
            (data.get("entry_date") or row["entry_date"]),
            hours,
            (data.get("description") or "").strip(),
            1 if data.get("billable", bool(row["billable"])) else 0,
            to_float(data.get("rate"), row["rate"]),
            tid,
        ),
    )
    conn.commit()
    return row_to_dict(conn.execute("SELECT * FROM time_entries WHERE id = ?", (tid,)).fetchone())


def delete_time_entry(conn, tid):
    row = conn.execute("SELECT * FROM time_entries WHERE id = ?", (tid,)).fetchone()
    if row is None:
        raise ApiError(404, "Time entry not found")
    if row["invoice_id"]:
        raise ApiError(400, "Cannot delete a time entry that has been invoiced")
    conn.execute("DELETE FROM time_entries WHERE id = ?", (tid,))
    conn.commit()
    return {"deleted": tid}


# --- Documents -------------------------------------------------------------

def list_documents(conn, params):
    clauses = []
    args = []
    if params.get("matter_id"):
        clauses.append("d.matter_id = ?")
        args.append(int(params["matter_id"]))
    if params.get("client_id"):
        clauses.append("d.client_id = ?")
        args.append(int(params["client_id"]))
    sql = (
        "SELECT d.*, m.title AS matter_title, c.name AS client_name "
        "FROM documents d "
        "LEFT JOIN matters m ON m.id = d.matter_id "
        "LEFT JOIN clients c ON c.id = d.client_id"
    )
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY d.created_at DESC"
    return rows_to_list(conn.execute(sql, args).fetchall())


def create_document(conn, data):
    require(data, "title")
    matter_id = data.get("matter_id")
    client_id = data.get("client_id")
    if matter_id:
        matter = conn.execute(
            "SELECT client_id FROM matters WHERE id = ?", (int(matter_id),)
        ).fetchone()
        if matter is None:
            raise ApiError(400, "matter_id does not reference an existing matter")
        # Inherit the client from the matter when not explicitly given.
        if not client_id:
            client_id = matter["client_id"]
    cur = conn.execute(
        """INSERT INTO documents (matter_id, client_id, title, doc_type, filename, content, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            int(matter_id) if matter_id else None,
            int(client_id) if client_id else None,
            data["title"].strip(),
            (data.get("doc_type") or "").strip(),
            (data.get("filename") or "").strip(),
            (data.get("content") or "").strip(),
            now_iso(),
        ),
    )
    conn.commit()
    return row_to_dict(conn.execute("SELECT * FROM documents WHERE id = ?", (cur.lastrowid,)).fetchone())


def delete_document(conn, did):
    row = conn.execute("SELECT * FROM documents WHERE id = ?", (did,)).fetchone()
    if row is None:
        raise ApiError(404, "Document not found")
    conn.execute("DELETE FROM documents WHERE id = ?", (did,))
    conn.commit()
    return {"deleted": did}


# --- Invoices --------------------------------------------------------------

VALID_INVOICE_STATUS = {"unpaid", "paid", "void"}


def _invoice_number(conn):
    year = date.today().year
    count = conn.execute(
        "SELECT COUNT(*) FROM invoices WHERE invoice_number LIKE ?", (f"INV-{year}-%",)
    ).fetchone()[0]
    return f"INV-{year}-{count + 1:04d}"


def list_invoices(conn, params):
    clauses = []
    args = []
    if params.get("client_id"):
        clauses.append("i.client_id = ?")
        args.append(int(params["client_id"]))
    if params.get("status"):
        clauses.append("i.status = ?")
        args.append(params["status"])
    sql = (
        "SELECT i.*, c.name AS client_name, m.title AS matter_title "
        "FROM invoices i "
        "JOIN clients c ON c.id = i.client_id "
        "LEFT JOIN matters m ON m.id = i.matter_id"
    )
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY i.issue_date DESC, i.id DESC"
    return rows_to_list(conn.execute(sql, args).fetchall())


def get_invoice(conn, iid):
    row = conn.execute(
        "SELECT i.*, c.name AS client_name, c.company AS client_company, "
        "c.email AS client_email, c.address AS client_address, m.title AS matter_title "
        "FROM invoices i JOIN clients c ON c.id = i.client_id "
        "LEFT JOIN matters m ON m.id = i.matter_id WHERE i.id = ?",
        (iid,),
    ).fetchone()
    if row is None:
        raise ApiError(404, "Invoice not found")
    invoice = dict(row)
    invoice["line_items"] = rows_to_list(
        conn.execute(
            "SELECT * FROM time_entries WHERE invoice_id = ? ORDER BY entry_date", (iid,)
        ).fetchall()
    )
    return invoice


def create_invoice(conn, data):
    """Generate an invoice from a matter's uninvoiced, billable time entries."""
    require(data, "matter_id")
    mid = int(data["matter_id"])
    matter = conn.execute("SELECT * FROM matters WHERE id = ?", (mid,)).fetchone()
    if matter is None:
        raise ApiError(400, "matter_id does not reference an existing matter")
    entries = conn.execute(
        "SELECT * FROM time_entries WHERE matter_id = ? AND billable = 1 AND invoice_id IS NULL",
        (mid,),
    ).fetchall()
    if not entries:
        raise ApiError(400, "No uninvoiced billable time entries for this matter")
    total = round(sum(e["hours"] * e["rate"] for e in entries), 2)
    cur = conn.execute(
        """INSERT INTO invoices
           (client_id, matter_id, invoice_number, issue_date, due_date, total, status, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'unpaid', ?, ?)""",
        (
            matter["client_id"],
            mid,
            _invoice_number(conn),
            (data.get("issue_date") or today_iso()),
            (data.get("due_date") or None),
            total,
            (data.get("notes") or "").strip(),
            now_iso(),
        ),
    )
    invoice_id = cur.lastrowid
    conn.execute(
        "UPDATE time_entries SET invoice_id = ? WHERE matter_id = ? AND billable = 1 AND invoice_id IS NULL",
        (invoice_id, mid),
    )
    conn.commit()
    return get_invoice(conn, invoice_id)


def update_invoice(conn, iid, data):
    inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (iid,)).fetchone()
    if inv is None:
        raise ApiError(404, "Invoice not found")
    status = (data.get("status") or inv["status"]).strip()
    if status not in VALID_INVOICE_STATUS:
        raise ApiError(400, f"status must be one of {sorted(VALID_INVOICE_STATUS)}")
    conn.execute(
        "UPDATE invoices SET status=?, due_date=?, notes=? WHERE id=?",
        (
            status,
            (data.get("due_date") or inv["due_date"]),
            (data.get("notes") if data.get("notes") is not None else inv["notes"]),
            iid,
        ),
    )
    conn.commit()
    return get_invoice(conn, iid)


def delete_invoice(conn, iid):
    inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (iid,)).fetchone()
    if inv is None:
        raise ApiError(404, "Invoice not found")
    # Release the time entries back to uninvoiced state.
    conn.execute("UPDATE time_entries SET invoice_id = NULL WHERE invoice_id = ?", (iid,))
    conn.execute("DELETE FROM invoices WHERE id = ?", (iid,))
    conn.commit()
    return {"deleted": iid}


# --- Dashboard -------------------------------------------------------------

def dashboard_stats(conn, params):
    one = lambda sql, a=(): conn.execute(sql, a).fetchone()[0]
    stats = {
        "clients": one("SELECT COUNT(*) FROM clients"),
        "matters_open": one("SELECT COUNT(*) FROM matters WHERE status = 'open'"),
        "matters_total": one("SELECT COUNT(*) FROM matters"),
        "hours_logged": round(one("SELECT COALESCE(SUM(hours),0) FROM time_entries"), 2),
        "unbilled_amount": round(
            one(
                "SELECT COALESCE(SUM(hours*rate),0) FROM time_entries "
                "WHERE billable = 1 AND invoice_id IS NULL"
            ),
            2,
        ),
        "outstanding_amount": round(
            one("SELECT COALESCE(SUM(total),0) FROM invoices WHERE status = 'unpaid'"), 2
        ),
        "paid_amount": round(
            one("SELECT COALESCE(SUM(total),0) FROM invoices WHERE status = 'paid'"), 2
        ),
    }
    stats["recent_matters"] = [
        _matter_with_client(conn, r)
        for r in conn.execute(
            "SELECT * FROM matters ORDER BY created_at DESC LIMIT 5"
        ).fetchall()
    ]
    stats["recent_time"] = rows_to_list(
        conn.execute(
            "SELECT t.*, m.title AS matter_title FROM time_entries t "
            "JOIN matters m ON m.id = t.matter_id ORDER BY t.created_at DESC LIMIT 5"
        ).fetchall()
    )
    return stats


# ---------------------------------------------------------------------------
# Routing
# ---------------------------------------------------------------------------
# Each route is (method, compiled-regex, handler). Handlers receive
# (conn, match, query_params, body) and return a JSON-serialisable value.

def _p(pattern):
    return re.compile("^" + pattern + "$")

ROUTES = [
    ("GET", _p(r"/api/stats"), lambda c, m, q, b: dashboard_stats(c, q)),

    ("GET", _p(r"/api/clients"), lambda c, m, q, b: list_clients(c, q)),
    ("POST", _p(r"/api/clients"), lambda c, m, q, b: create_client(c, b)),
    ("GET", _p(r"/api/clients/(\d+)"), lambda c, m, q, b: get_client(c, int(m.group(1)))),
    ("PUT", _p(r"/api/clients/(\d+)"), lambda c, m, q, b: update_client(c, int(m.group(1)), b)),
    ("DELETE", _p(r"/api/clients/(\d+)"), lambda c, m, q, b: delete_client(c, int(m.group(1)))),

    ("GET", _p(r"/api/matters"), lambda c, m, q, b: list_matters(c, q)),
    ("POST", _p(r"/api/matters"), lambda c, m, q, b: create_matter(c, b)),
    ("GET", _p(r"/api/matters/(\d+)"), lambda c, m, q, b: get_matter(c, int(m.group(1)))),
    ("PUT", _p(r"/api/matters/(\d+)"), lambda c, m, q, b: update_matter(c, int(m.group(1)), b)),
    ("DELETE", _p(r"/api/matters/(\d+)"), lambda c, m, q, b: delete_matter(c, int(m.group(1)))),

    ("GET", _p(r"/api/time_entries"), lambda c, m, q, b: list_time_entries(c, q)),
    ("POST", _p(r"/api/time_entries"), lambda c, m, q, b: create_time_entry(c, b)),
    ("PUT", _p(r"/api/time_entries/(\d+)"), lambda c, m, q, b: update_time_entry(c, int(m.group(1)), b)),
    ("DELETE", _p(r"/api/time_entries/(\d+)"), lambda c, m, q, b: delete_time_entry(c, int(m.group(1)))),

    ("GET", _p(r"/api/documents"), lambda c, m, q, b: list_documents(c, q)),
    ("POST", _p(r"/api/documents"), lambda c, m, q, b: create_document(c, b)),
    ("DELETE", _p(r"/api/documents/(\d+)"), lambda c, m, q, b: delete_document(c, int(m.group(1)))),

    ("GET", _p(r"/api/invoices"), lambda c, m, q, b: list_invoices(c, q)),
    ("POST", _p(r"/api/invoices"), lambda c, m, q, b: create_invoice(c, b)),
    ("GET", _p(r"/api/invoices/(\d+)"), lambda c, m, q, b: get_invoice(c, int(m.group(1)))),
    ("PUT", _p(r"/api/invoices/(\d+)"), lambda c, m, q, b: update_invoice(c, int(m.group(1)), b)),
    ("DELETE", _p(r"/api/invoices/(\d+)"), lambda c, m, q, b: delete_invoice(c, int(m.group(1)))),
]


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "PracticeMgmt/1.0"

    # -- helpers ----------------------------------------------------------
    def _send_json(self, obj, status=200):
        payload = json.dumps(obj, default=str).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        if not raw:
            return {}
        try:
            data = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            raise ApiError(400, "Request body is not valid JSON")
        if not isinstance(data, dict):
            raise ApiError(400, "Request body must be a JSON object")
        return data

    def _query(self, parsed):
        params = {}
        for pair in parsed.query.split("&"):
            if not pair:
                continue
            if "=" in pair:
                k, v = pair.split("=", 1)
                from urllib.parse import unquote_plus
                params[unquote_plus(k)] = unquote_plus(v)
            else:
                params[pair] = ""
        return params

    # -- static files -----------------------------------------------------
    def _serve_static(self, path):
        if path == "/" or path == "":
            path = "/index.html"
        # Prevent directory traversal.
        safe = os.path.normpath(path).lstrip("/\\")
        full = os.path.join(STATIC_DIR, safe)
        if not full.startswith(STATIC_DIR) or not os.path.isfile(full):
            self.send_error(404, "Not found")
            return
        ext = os.path.splitext(full)[1]
        ctype = CONTENT_TYPES.get(ext, "application/octet-stream")
        with open(full, "rb") as fh:
            body = fh.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # -- dispatch ---------------------------------------------------------
    def _dispatch(self, method):
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/"):
            if method == "GET":
                self._serve_static(path)
            else:
                self.send_error(404, "Not found")
            return

        for route_method, regex, handler in ROUTES:
            if route_method != method:
                continue
            match = regex.match(path)
            if not match:
                continue
            conn = get_conn()
            try:
                query = self._query(parsed)
                body = self._read_body() if method in ("POST", "PUT") else {}
                result = handler(conn, match, query, body)
                status = 201 if method == "POST" else 200
                self._send_json(result, status)
            except ApiError as exc:
                self._send_json({"error": exc.message}, exc.status)
            except Exception as exc:  # noqa: BLE001 - surface as 500
                self._send_json({"error": f"Internal error: {exc}"}, 500)
            finally:
                conn.close()
            return

        self._send_json({"error": f"No route for {method} {path}"}, 404)

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PUT(self):
        self._dispatch("PUT")

    def do_DELETE(self):
        self._dispatch("DELETE")

    def log_message(self, fmt, *args):  # quieter logging
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main():
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Law Firm Practice Management System")
    print(f"  Database : {DB_PATH}")
    print(f"  Serving  : http://{HOST}:{PORT}  (open http://localhost:{PORT})")
    print(f"  Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.shutdown()


if __name__ == "__main__":
    main()
