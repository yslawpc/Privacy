# Law Firm Practice Management System

A lightweight, self-contained practice management application for a small law
firm. It covers the core areas of day-to-day practice — **clients, matters,
time tracking, documents, and billing** — in a single application with a clean
web interface.

The whole thing runs on the **Python standard library only** (no `pip install`,
no build step) with a **SQLite** database and a vanilla-JavaScript frontend.

![Dashboard](docs/dashboard.png)

## Features

- **User accounts & access control** — password-protected login with server-side
  sessions. Two roles: **Admin** (full access plus user management) and
  **Member** (full access to practice data, but cannot manage users). On first
  run the app has no users and shows a one-time screen to create the initial
  administrator; admins then create additional accounts.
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
# 1. (Optional) load realistic demo data + demo login accounts
python3 seed.py

# 2. Start the server
python3 app.py

# 3. Open the app
#    http://localhost:8000
```

**First run (no demo data):** the app shows a **setup screen** to create the
first administrator account. Sign in with it, then use the **Users** section to
add colleagues.

**With demo data (`seed.py`):** log in with one of the seeded accounts printed
by the script:

| Role   | Username    | Password    |
|--------|-------------|-------------|
| Admin  | `admin`     | `admin123`  |
| Member | `jattorney` | `member123` |

> These demo passwords are for local evaluation only — change or remove them
> before any real use (edit them under **Users**, or start fresh).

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
users   sessions─┘(one per login)
clients ──< matters ──< time_entries >── invoices
                   └──< documents
```

- A **user** has a role (`admin` / `member`); a **session** row backs each login.
- A **client** has many **matters** (deleting a client cascades to its matters).
- A **matter** has many **time entries** and **documents**.
- An **invoice** is generated from a matter's uninvoiced billable time entries;
  each covered entry is stamped with the invoice id so it is not billed twice.

## Authentication

- Passwords are hashed with **PBKDF2-HMAC-SHA256** (200k iterations, per-user
  random salt) — never stored in plaintext.
- Login creates a server-side **session**; the token is sent as an
  **HttpOnly**, `SameSite=Lax` cookie and expires after 12 hours.
- Every `/api` endpoint except `GET /api/auth/status`, `POST /api/auth/setup`,
  and `POST /api/auth/login` requires a valid session; user-management endpoints
  additionally require the `admin` role.

## REST API

All endpoints return JSON. IDs are integers. Auth column: **public** = no login,
**user** = any logged-in user, **admin** = admin role only.

| Method & path                | Auth   | Description                             |
|------------------------------|--------|-----------------------------------------|
| `GET /api/auth/status`       | public | Whether setup is needed + current user  |
| `POST /api/auth/setup`       | public | Create the first admin (first run only) |
| `POST /api/auth/login`       | public | Sign in (sets session cookie)           |
| `POST /api/auth/logout`      | user   | Sign out                                |
| `PUT /api/auth/password`     | user   | Change your own password                |
| `GET/POST /api/users`        | admin  | List / create users                     |
| `PUT/DELETE /api/users/{id}` | admin  | Update (role, status, reset pw) / delete |
| `GET /api/stats`             | user   | Dashboard roll-up                       |
| `GET/POST /api/clients`      | user   | List (`?q=`) / create clients           |
| `GET/PUT/DELETE /api/clients/{id}` | user | Read / update / delete a client       |
| `GET/POST /api/matters`      | user   | List (`?client_id=`, `?status=`, `?q=`) / create |
| `GET/PUT/DELETE /api/matters/{id}` | user | Read / update / delete a matter       |
| `GET/POST /api/time_entries` | user   | List (`?matter_id=`, `?uninvoiced=1`) / create |
| `PUT/DELETE /api/time_entries/{id}` | user | Update / delete (blocked once invoiced) |
| `GET/POST /api/documents`    | user   | List (`?matter_id=`, `?client_id=`) / create |
| `DELETE /api/documents/{id}` | user   | Delete a document                       |
| `GET/POST /api/invoices`     | user   | List (`?client_id=`, `?status=`) / generate |
| `GET/PUT/DELETE /api/invoices/{id}` | user | Read / update status / delete         |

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

This is a self-contained MVP. It now has login-based authentication and
role-based access control, and stores data in a local SQLite file. Before
exposing it beyond a trusted network you should serve it over **HTTPS** (and add
the `Secure` flag to the session cookie in `app.py`), since the login cookie
would otherwise travel in the clear. Natural next steps: password-reset flow,
audit logging, calendaring/deadlines, trust (IOLTA) accounting, and file
uploads/storage for documents.
