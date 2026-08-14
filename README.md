# Law Firm Practice Management System

A lightweight, self-contained practice management application for a small law
firm. It covers the core areas of day-to-day practice — **clients, matters,
time tracking, documents, and billing** — in a single application with a clean
web interface.

The whole thing runs on the **Python standard library only** (no `pip install`,
no build step) with a **SQLite** database and a vanilla-JavaScript frontend.

![Dashboard](docs/dashboard.png)

## Features

- **Dashboard** — firm-wide roll-up: client count, open matters, hours logged,
  unbilled work, outstanding and collected amounts, plus recent activity.
- **Clients** — contact records with company, email, phone, address, and notes;
  searchable, with each client's matters listed on their profile.
- **Matters** — cases/engagements tied to a client, each with a matter number,
  practice area, status (open / pending / closed), and a billing rate. Filter
  and search across all matters.
- **Time tracking** — log billable and non-billable time against a matter. The
  rate defaults to the matter's billing rate. Live totals per matter and
  firm-wide.
- **Documents** — attach document records (title, type, filename, notes/content)
  to matters and clients.
- **Billing** — generate an invoice from a matter's uninvoiced billable time
  with one click. Invoices get a sequential number (`INV-YYYY-NNNN`), itemize
  the underlying time entries, and can be marked paid or voided. Deleting an
  invoice returns its time entries to the unbilled pool.

## Requirements

- Python 3.8+ (tested on 3.11). No third-party packages.

## Getting started

```bash
# 1. (Optional) load realistic demo data
python3 seed.py

# 2. Start the server
python3 app.py

# 3. Open the app
#    http://localhost:8000
```

To start fresh, stop the server and delete `practice.db`.

### Configuration

The server reads a few optional environment variables:

| Variable   | Default        | Purpose                          |
|------------|----------------|----------------------------------|
| `PMS_PORT` | `8000`         | Port to listen on                |
| `PMS_HOST` | `0.0.0.0`      | Interface to bind                |
| `PMS_DB`   | `practice.db`  | SQLite database file path        |

```bash
PMS_PORT=9000 python3 app.py
```

## Project layout

```
app.py            # HTTP server, REST API, and SQLite schema/data access
seed.py           # Optional realistic demo data
static/
  index.html      # App shell
  styles.css      # Styling
  app.js          # Single-page frontend (routing + views)
practice.db       # SQLite database (created on first run; git-ignored)
```

## Data model

```
clients ──< matters ──< time_entries >── invoices
                   └──< documents
```

- A **client** has many **matters** (deleting a client cascades to its matters).
- A **matter** has many **time entries** and **documents**.
- An **invoice** is generated from a matter's uninvoiced billable time entries;
  each covered entry is stamped with the invoice id so it is not billed twice.

## REST API

All endpoints return JSON. IDs are integers.

| Method & path                | Description                                   |
|------------------------------|-----------------------------------------------|
| `GET /api/stats`             | Dashboard roll-up                             |
| `GET/POST /api/clients`      | List (supports `?q=`) / create clients        |
| `GET/PUT/DELETE /api/clients/{id}` | Read / update / delete a client         |
| `GET/POST /api/matters`      | List (`?client_id=`, `?status=`, `?q=`) / create |
| `GET/PUT/DELETE /api/matters/{id}` | Read / update / delete a matter         |
| `GET/POST /api/time_entries` | List (`?matter_id=`, `?uninvoiced=1`) / create |
| `PUT/DELETE /api/time_entries/{id}` | Update / delete (blocked once invoiced) |
| `GET/POST /api/documents`    | List (`?matter_id=`, `?client_id=`) / create  |
| `DELETE /api/documents/{id}` | Delete a document                             |
| `GET/POST /api/invoices`     | List (`?client_id=`, `?status=`) / generate   |
| `GET/PUT/DELETE /api/invoices/{id}` | Read / update status / delete           |

### Example

```bash
# Create a client
curl -X POST http://localhost:8000/api/clients \
  -H 'Content-Type: application/json' \
  -d '{"name":"Acme Corp","email":"legal@acme.com"}'

# Open a matter for that client at $350/hr
curl -X POST http://localhost:8000/api/matters \
  -H 'Content-Type: application/json' \
  -d '{"client_id":1,"title":"Acme v. Widget","billing_rate":350}'

# Log 2.5 billable hours
curl -X POST http://localhost:8000/api/time_entries \
  -H 'Content-Type: application/json' \
  -d '{"matter_id":1,"hours":2.5,"description":"Drafted complaint"}'

# Generate an invoice from the unbilled time
curl -X POST http://localhost:8000/api/invoices \
  -H 'Content-Type: application/json' -d '{"matter_id":1}'
```

## Notes and scope

This is a self-contained MVP meant to run locally. It has no authentication and
stores data in a local SQLite file, so it is intended for single-user or
trusted-network use, not public deployment as-is. Natural next steps would be
user accounts and access control, calendaring/deadlines, trust (IOLTA)
accounting, and file uploads/storage for documents.
```
