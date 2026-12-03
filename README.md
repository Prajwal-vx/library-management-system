# SMART LIBRARY — Beyond Books. Beyond Boundaries.

A server-rendered library desk built with FastAPI, Jinja2, SQLAlchemy, and SQLite. The application uses a modular route structure, service-layer circulation rules, and environment-backed settings.

This workspace contains three independent applications: the library desk in the root, a React/Express implementation in `fullstack-lms/`, and the Learnwell course LMS in `lms/`. Each has its own setup guide and database. The library setup and database commands below apply only to the root application.

## Run locally

Windows PowerShell:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup.ps1
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

macOS/Linux:

```sh
sh scripts/setup.sh
. .venv/bin/activate
python -m uvicorn app.main:app --reload
```

Open <http://127.0.0.1:8000>. Interactive API documentation is available at `/docs` and `/redoc`.

Members can sign in with their library ID (the `member_code` on their account) or email. Librarian and administrator accounts use email. New passwords are hashed with bcrypt; existing Argon2 hashes remain verifiable so current accounts continue to work. Bcrypt accepts at most 72 UTF-8 bytes, which the account creation flow enforces.

There is no email-based self-service password reset. Staff can reset a member password from the **Students** page: choose **Reset password**, set a temporary password (or generate one), and share it securely. A local administrator can still reset any account, including staff accounts, from the project folder with `.\.venv\Scripts\python.exe scripts\reset_password.py`; the tool prompts for the account email/member ID, confirms the target, and asks for the new password twice without displaying it.

## Project layout

- `app/main.py` creates the application, middleware, and shared error handlers.
- `app/routes/web.py` serves browser pages and form actions.
- `app/routes/api.py` exposes versionable JSON endpoints under `/api`.
- `app/routes/smart.py` contains smart discovery, reading passport, study booking, community, analytics, request, notification, and copy-condition endpoints.
- `app/routes/common.py` contains shared page authentication and template setup.
- `app/schemas/api.py` validates API request bodies.
- `app/services.py` owns circulation and fine rules independently of HTTP and templates.
- `app/models.py`, `app/database.py`, and `app/config.py` define persistence, sessions, and environment settings.
- `app/templates/` contains Jinja pages; `app/static/` contains the stylesheet, menu behavior, and favicon.
- `migrations/`, `scripts/`, and `tests/` hold schema changes, setup helpers, and service checks.
- `lms/` is an independent LMS application and does not share the library database.
- `fullstack-lms/` is an independent React + Express + MySQL implementation; use its README and package scripts to run it.
- `outputs/` contains earlier exported project snapshots and reports. They are archival copies, not runtime dependencies.
- `work/` contains the pre-hardening recovery snapshot. Keep it separate from the active application.

The `/api` prefix is kept as the stable API boundary. New endpoint groups can be added as separate `APIRouter` modules and included in `app/main.py`. Business state is persisted through SQLAlchemy transactions; browser authentication uses signed, revocable `HttpOnly; SameSite=Lax` cookies. Cookies are `Secure` by default (`COOKIE_SECURE=true`); plain-HTTP local development may opt out explicitly, but an HTTPS `PUBLIC_BASE_URL` rejects `COOKIE_SECURE=false`. Serve the app over HTTPS so browsers send the session cookie. `PUBLIC_BASE_URL` is also the trusted browser origin for CSRF checks behind a TLS-terminating proxy. The token endpoint sets the cookie and does not return the token in its JSON body. API clients may authenticate with bearer tokens. Circulation policy belongs in `app/services.py`, so UI handlers remain adapters rather than a second source of policy.

## Database operations

Alembic migrations are the only supported way to create or change the schema. Application startup does not create or modify tables. A missing or outdated schema should be fixed by applying migrations before starting the web server.

Windows PowerShell, from the project root:

```powershell
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe scripts\backup_database.py
.\.venv\Scripts\python.exe -m alembic upgrade head
```

For a schema change, update the SQLAlchemy models, generate a revision, review the generated operations, then back up and apply it:

```powershell
.\.venv\Scripts\python.exe -m alembic revision --autogenerate -m "describe the change"
.\.venv\Scripts\python.exe scripts\backup_database.py
.\.venv\Scripts\python.exe -m alembic upgrade head
```

The backup utility supports file-based SQLite databases. It checks the source, takes a consistent snapshot while SQLite is open, verifies the backup, and refuses to overwrite an existing file. Backups are written to the ignored `backups/` directory by default. Copy backups to a separate protected storage location as part of an operational schedule; a backup on the same disk is not disaster recovery. For PostgreSQL deployments, use scheduled `pg_dump` backups and periodically test restoring them to a separate database.

To restore a SQLite backup, stop the server first, make a separate copy of the current database file, then replace the file named by `DATABASE_URL` with the verified backup. Start the server and check `/health`; keep the pre-restore copy until the restored data is confirmed. The health endpoint checks connectivity and verifies that the database is at the latest migration revision without exposing connection details.

## Production deployment

The included SQLite configuration is for local use. For a multi-user production deployment, configure a protected PostgreSQL URL and secret in the service environment, use private durable storage for softcopies, run `python -m alembic upgrade head` as a release step, and serve the app behind an HTTPS reverse proxy. Keep the service working directory at the project root because templates, static assets, and Alembic configuration use project-relative paths. Do not run the sample seeder in production. Configure monitored backups and verify a restore before relying on them. This repository does not include a hosting-specific deployment manifest.

## Configuration

Copy `.env.example` to `.env`; setup scripts do this automatically. Keep secrets and environment-specific values out of source control.

| Variable | Purpose |
|---|---|
| `SECRET_KEY` | Signing key for access tokens; set a unique random value |
| `DATABASE_URL` | SQLAlchemy database URL |
| `UPLOAD_DIR` | Private softcopy storage location |
| `ACCESS_TOKEN_MINUTES` | Session lifetime |
| `LOAN_DAYS` | Standard loan period |
| `FINE_RATE_PER_DAY`, `FINE_CAP` | Fine policy |
| `MAX_UPLOAD_MB` | Upload size limit |
| `PUBLIC_BASE_URL` | Public origin embedded in generated copy QR codes |
| `LIBRARY_HELP_EMAIL`, `LIBRARY_HELP_PHONE` | Optional contact details shown on the public `/help` page |
| `SELF_SERVICE_ENABLED` | Allow students to borrow and return copies from the QR/copy page (default `true`) |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | Optional OpenAI-compatible query extraction; leave unset to use local retrieval fallback |

Never commit `.env`, database files, or uploaded books.

The configured loan period and fine rate/cap are deployment defaults, not confirmed library policy. Set them only to values approved by the library. The stated search target (under 2 seconds) and 99.5% semester-hour availability target have not been load-tested or operationally measured; production acceptance requires an agreed peak-load profile and monitored hosting.

## Initial accounts

The seed script creates no accounts with default passwords. Set unique `SEED_ADMIN_PASSWORD`, `SEED_LIBRARIAN_PASSWORD`, and `SEED_MEMBER_PASSWORD` values before seeding accounts. Leave them unset to seed catalogue data without changing account credentials.

## Workflows and API

The desk supports catalogue search, copy management, membership, issue/return/renew, reservations, fines, reports, and member accounts. Students can borrow and return copies themselves by opening a copy QR label (or `/scan` and typing the barcode); self-service reuses the same circulation rules, limits, reservations, fines, and audit logging as the staff desk. Issue and return activity streams to open student and staff pages over `/api/live` (server-sent events), so loan lists and dashboards refresh as circulation changes. Set `SELF_SERVICE_ENABLED=false` to require staff-mediated circulation. Signed-in users can update their own name, email, phone, and private profile image at `/account`; uploaded JPEG/PNG images are validated and stored under `UPLOAD_DIR/profile-images`, and served only to the signed-in account owner. Password changes verify the current password and revoke the active session. Staff can reset a member password from the Students page. Payment confirmation, returns, and reservation cancellations ask for confirmation before submitting. Staff payment confirmation writes a `payments` receipt and updates fine status in the same database transaction. Circulation issue/return and fine payment actions also write persistent `audit_logs`; administrators can review recent events at `GET /api/audit-logs` (maximum 500 records). Smart-library routes cover discovery/assistant, reading passports, study bookings, student book requests, moderated reviews, analytics, notification preferences, and copy inspections. See [the smart-library feature report](docs/SMART_LIBRARY_FEATURE_STATUS.md) for routes, setup requirements, and module limits. Core JSON resources include `/api/auth/token`, `/api/dashboard`, `/api/titles`, `/api/copies`, `/api/members`, `/api/circulation`, `/api/reservations`, `/api/me`, `/api/fines`, `/api/softcopies`, and `/api/notifications`.

Request and response schemas are documented by FastAPI in `/docs`. SQLite is the local default; SQLAlchemy allows a PostgreSQL URL to be supplied for a later multi-user deployment.

The PWA requires HTTPS outside localhost. It caches static assets and catalog search responses only; private pages and circulation writes are never cached or synchronized offline. Configure study spaces and set the public application URL before printing QR labels. The smart-library feature report lists which modules are complete, partial, or require additional deployment services.

The sign-in, help, and all in-app pages include a **Display settings** control for larger text, high contrast, and reduced motion. Preferences are stored in the browser on that device, so they work before sign-in and do not change another person's settings on a shared computer. The public `/help` page explains sign-in, password help, display settings, keyboard navigation, borrowing, and contact details; set `LIBRARY_HELP_EMAIL` or `LIBRARY_HELP_PHONE` to show local contact information.

Requirement discovery activities (interviews, observation, surveys, and legacy-system study) have not been conducted in this workspace. Reservation expiry, borrowing limits, and fine rules should be confirmed with library stakeholders before production use.
