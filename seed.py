#!/usr/bin/env python3
"""Populate the practice management database with realistic demo data.

Usage::

    python3 seed.py          # seeds practice.db (or $PMS_DB)

Running it again resets the demo data (existing rows are cleared first).
This is safe to run against a throwaway database; do not run it against a
database that holds real records.
"""

import app


def clear(conn):
    for table in ("sessions", "time_entries", "documents", "invoices",
                  "matters", "clients", "users"):
        conn.execute(f"DELETE FROM {table}")
    # Reset autoincrement counters so IDs are predictable in the demo.
    conn.execute("DELETE FROM sqlite_sequence")
    conn.commit()


def seed_users(conn):
    """Create demo login accounts. Credentials are printed for convenience;
    change or remove them before any real use."""
    users = [
        {"username": "admin", "name": "Firm Administrator",
         "email": "admin@example.com", "password": "admin123", "role": "admin"},
        {"username": "jattorney", "name": "Jordan Attorney",
         "email": "jordan@example.com", "password": "member123", "role": "member"},
    ]
    for u in users:
        app._insert_user(conn, u, role=u["role"])
    return users


def seed():
    app.init_db()
    conn = app.get_conn()
    clear(conn)
    users = seed_users(conn)

    clients = [
        {"name": "Miriam Feldman", "company": "Feldman Bakery LLC",
         "email": "miriam@feldmanbakery.com", "phone": "(212) 555-0142",
         "address": "88 Lexington Ave, New York, NY 10016",
         "notes": "Long-standing commercial client. Prefers email."},
        {"name": "David Okonkwo", "company": "",
         "email": "d.okonkwo@example.com", "phone": "(347) 555-0199",
         "address": "540 Ocean Pkwy, Brooklyn, NY 11218",
         "notes": "Estate planning and a residential closing."},
        {"name": "Northwind Realty", "company": "Northwind Realty Partners",
         "email": "counsel@northwindrp.com", "phone": "(646) 555-0110",
         "address": "1 Whitehall St, New York, NY 10004",
         "notes": "Repeat real-estate client. Volume closings."},
    ]
    cids = [app.create_client(conn, c)["id"] for c in clients]

    matters = [
        {"client_id": cids[0], "title": "Feldman Bakery — Commercial Lease Dispute",
         "matter_number": "2026-0031", "practice_area": "Commercial Litigation",
         "status": "open", "billing_rate": 375,
         "description": "Dispute with landlord over CAM charges and lease renewal terms."},
        {"client_id": cids[0], "title": "Feldman Bakery — Trademark Registration",
         "matter_number": "2026-0044", "practice_area": "Intellectual Property",
         "status": "pending", "billing_rate": 350,
         "description": "USPTO application for the 'Feldman's' word mark and logo."},
        {"client_id": cids[1], "title": "Okonkwo — Estate Plan",
         "matter_number": "2026-0052", "practice_area": "Trusts & Estates",
         "status": "open", "billing_rate": 300,
         "description": "Will, health-care proxy, and revocable living trust."},
        {"client_id": cids[2], "title": "Northwind — 240 Front St Acquisition",
         "matter_number": "2026-0058", "practice_area": "Real Estate",
         "status": "closed", "billing_rate": 400,
         "description": "Purchase and financing of a mixed-use building. Closed."},
    ]
    mids = [app.create_matter(conn, m)["id"] for m in matters]

    time_entries = [
        (mids[0], "2026-08-03", 3.5, "Reviewed lease and CAM ledgers; memo to file", True),
        (mids[0], "2026-08-05", 2.0, "Call with client; drafted demand letter", True),
        (mids[0], "2026-08-08", 1.5, "Legal research on CAM pass-through limits", True),
        (mids[1], "2026-07-28", 1.0, "Trademark clearance search", True),
        (mids[1], "2026-07-30", 2.5, "Prepared and filed USPTO application", True),
        (mids[2], "2026-08-06", 2.0, "Initial estate planning consultation", True),
        (mids[2], "2026-08-11", 3.0, "Drafted will and revocable trust", True),
        (mids[2], "2026-08-12", 0.5, "Administrative — scheduling signing", False),
        (mids[3], "2026-06-15", 6.0, "Due diligence and title review", True),
        (mids[3], "2026-06-20", 4.0, "Closing preparation and attendance", True),
    ]
    for mid, d, h, desc, billable in time_entries:
        app.create_time_entry(conn, {
            "matter_id": mid, "entry_date": d, "hours": h,
            "description": desc, "billable": billable,
        })

    documents = [
        {"matter_id": mids[0], "title": "Commercial Lease (executed)", "doc_type": "Contract",
         "filename": "feldman-lease-2019.pdf",
         "content": "Fully-executed 2019 commercial lease. See Article 7 for CAM provisions."},
        {"matter_id": mids[0], "title": "Demand Letter to Landlord", "doc_type": "Correspondence",
         "filename": "demand-letter.docx",
         "content": "Draft demand letter regarding disputed CAM charges for 2024-2025."},
        {"matter_id": mids[2], "title": "Last Will and Testament (draft)", "doc_type": "Estate Document",
         "filename": "okonkwo-will-v2.docx",
         "content": "Second draft incorporating client's requested changes to residuary clause."},
        {"matter_id": mids[3], "title": "Title Commitment", "doc_type": "Closing Document",
         "filename": "240front-title.pdf",
         "content": "Title insurance commitment for 240 Front St. Schedule B exceptions reviewed."},
    ]
    for d in documents:
        app.create_document(conn, d)

    # Generate and pay an invoice for the closed real-estate matter.
    inv = app.create_invoice(conn, {"matter_id": mids[3], "due_date": "2026-07-15"})
    app.update_invoice(conn, inv["id"], {"status": "paid"})

    # Generate (but leave unpaid) an invoice for the trademark work.
    app.create_invoice(conn, {"matter_id": mids[1], "due_date": "2026-08-31"})

    conn.close()
    print("Seeded demo data:")
    print(f"  {len(users)} users, {len(clients)} clients, {len(matters)} matters, "
          f"{len(time_entries)} time entries, {len(documents)} documents, 2 invoices")
    print(f"  Database: {app.DB_PATH}")
    print("")
    print("Demo login accounts (change these before real use):")
    for u in users:
        print(f"  {u['role']:6} — username: {u['username']:10} password: {u['password']}")
    print("")
    print("Start the app with:  python3 app.py")


if __name__ == "__main__":
    seed()
