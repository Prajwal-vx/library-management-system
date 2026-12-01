# Shelfwise / WCBT Library Management System (React + Express + MySQL)

This is a new, separately scaffolded implementation of the LMS. The original Python/FastAPI application in the repository root is untouched.

> **Status:** MySQL schema, Express REST API, React/Tailwind SPA, the 14 differentiator features, 13 smart-library features, and 15 advanced academic/operations modules are implemented. The advanced module report is in [ADVANCED_MODULES.md](./ADVANCED_MODULES.md). The base schema has not been executed against a live MySQL server in this environment; load `db/schema.sql`, then run `npm run migrate` in your environment before starting the API.

---

## 1. Project folder structure

```text
fullstack-lms/
├── db/
│   ├── schema.sql                 # MySQL 8 base schema, views, triggers, settings
│   └── migrations/                # Versioned advanced-module migrations
├── ADVANCED_MODULES.md            # 15-module implementation report
├── backend/
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── app.js                 # Express app wiring
│       ├── server.js              # HTTP server + graceful shutdown
│       ├── config/env.js
│       ├── db/pool.js             # mysql2 pool + transaction helper
│       ├── middleware/            # JWT, RBAC, validation, errors, rate limiting
│       ├── models/                # SQL data access
│       ├── services/              # Business transactions
│       ├── controllers/
│       ├── routes/index.js        # Central route registry
│       ├── utils/                 # Audit, CSV, dates, JWT, responses
│       └── scripts/               # seed.js, accrue-fines.js
└── frontend/
    ├── index.html                 # PWA manifest + theme metadata
    ├── public/
    │   ├── manifest.webmanifest
    │   ├── sw.js                  # Offline app-shell service worker
    │   ├── pwa-icon.svg
    │   └── wcbt-logo*.png
    └── src/
        ├── api/client.js          # JWT envelope client + CSV download
        ├── auth/AuthContext.jsx
        ├── components/            # AppShell, DataTable, Modal, toast, shared UI
        ├── config/navigation.js   # Role-aware navigation + page titles
        ├── config/preferences.js  # Theme/language state + Spanish labels
        ├── pages/                 # Base pages + 27 feature pages
        ├── App.jsx                # Route table
        └── main.jsx               # PWA registration
```

---

## 2. Setup and run

### Prerequisites

- Node.js 18+
- MySQL 8.0.16+ (CHECK constraints, JSON, triggers, FULLTEXT)
- npm

### 1. Create the database

```bash
mysql -u root -p < db/schema.sql
```

### 2. Configure and seed the API

```bash
cd backend
npm ci
cp .env.example .env
npm run migrate
npm run seed
npm run dev
```

Key `backend/.env` values:

```env
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your-password
DB_NAME=lms_db
JWT_SECRET=a-long-random-secret-at-least-32-chars
PORT=4000
CORS_ORIGIN=http://localhost:5173,http://127.0.0.1:5173
# Required in production; optional locally (the reset link is printed to the API console)
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=library@example.com
SMTP_PASSWORD=your-smtp-password
SMTP_FROM=Library <no-reply@example.com>
PUBLIC_APP_URL=https://library.example.com
```

`JWT_SECRET` must be set explicitly in every environment and be at least 32 characters. Password-reset tokens are never returned by the API; the backend emails a link to `PUBLIC_APP_URL/forgot-password#token=…` (the token stays in the URL fragment and is not sent to a server). Without SMTP in local development the link is printed to the API console and the response says so. Public registration is limited to 5 requests/hour per client and the API has a 600 requests/15-minute backstop.

API base URL: `http://localhost:4000/api` in development. Production builds default to same-origin `/api` unless `VITE_API_URL` is set explicitly.
Health check: `GET http://localhost:4000/api/health`

The seed creates initial staff and member accounts. Set `SEED_PASSWORD` to a unique password of at least 12 characters before running it, then sign in and change the initial passwords before inviting real users. The application does not publish sample credentials in the login screen.

| Email | Role |
| --- | --- |
| `admin@wcbt.edu` | Admin |
| `librarian@wcbt.edu` | Librarian |
| `faculty@wcbt.edu` | Faculty (course-pack author) |
| `member@wcbt.edu` | Member (student ID `WCBT-1001`) |

The seed also creates four located shelves, sample catalogue and discovery data, a starter reading challenge, a welcome notice, reading streaks/badges, a wishlist, a course pack, a donated book listing, a sample review, and an active loan with smart due reminders. Treat these as development data; review/remove them before loading production records.

For production, use a dedicated least-privilege MySQL account, a database password, a unique `JWT_SECRET` with at least 32 characters, only the real HTTPS frontend origin(s) in `CORS_ORIGIN`, SMTP delivery settings, and a public HTTPS `PUBLIC_APP_URL`. Production startup rejects placeholder JWT secrets, a root/empty-password database setup, localhost CORS origins, and missing SMTP/origin configuration. Keep the seed password out of committed files and shell history; do not run the seed command against a populated production database. Non-staff callers of event/group detail endpoints receive only counts, their own redacted records, and allow-listed member names — private emails, student IDs, phones, and notes are staff-only.

### 3. Configure and run the frontend

```bash
cd frontend
npm ci
cp .env.example .env   # optional; defaults to http://localhost:4000/api
npm run dev
```

Frontend URL: `http://localhost:5173`

Production/PWA check:

```bash
cd frontend
npm run build
npm run preview
```

The service worker registers only in production builds. Use preview (or any static host) to test the installable app shell and the Offline & Sync page.

### 4. Maintenance jobs

```bash
cd backend
npm run accrue-fines
```

Accrues late fines for overdue active loans and expires stale ready reservations. Drop-box loans are excluded until staff verifies the return. Schedule it hourly in production.

Run the automated tests:

```bash
cd backend
npm test
```

The suite uses `node:test` and covers role boundaries plus pure policy helpers for the advanced modules. It does not require a running MySQL server.

See [the production readiness audit](../docs/PRODUCTION_READINESS.md) for verified checks and release blockers.

---

## 3. Architecture overview

```text
React SPA + PWA
  │  Authorization: Bearer <JWT>
  ▼
Express REST API
  ├── Helmet, CORS, JSON parsing, Morgan, auth rate limits
  ├── JWT + sessions table + token_version revocation
  ├── Role middleware (admin / librarian / faculty / member)
  ├── express-validator input checks
  ├── Controllers → Services → Models
  └── Pure policy helpers with node:test coverage, then Central AppError + MySQL error mapping
  ▼
MySQL 8
  ├── Transactions + row locks for stock, loans, queues, group approvals
  ├── Triggers keep books.available_copies correct
  ├── Versioned migrations plus views for book/copy passports
  └── Audit log, sensitive-access logging, and trust-changing actions
```

### Authentication flow

1. `POST /api/auth/login` verifies a bcrypt hash and returns a signed JWT.
2. Each login creates a `sessions` row keyed by the JWT `jti`.
3. Protected requests check signature, `token_version`, user status, and session validity.
4. `POST /api/auth/logout` revokes only the current session.
5. Password reset increments `token_version` and revokes all sessions.

### Response envelope

Success:

```json
{ "success": true, "data": {}, "pagination": {}, "summary": {} }
```

Failure:

```json
{
  "success": false,
  "error": {
    "code": "BAD_REQUEST",
    "message": "Validation failed",
    "details": [{ "field": "email", "message": "Invalid email" }]
  }
}
```

Common codes: `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `REQUEST_FAILED`.

### Role matrix

| Capability | Admin / Librarian | Member |
| --- | --- | --- |
| Search books, shelf locator, mood finder, passport | Yes | Yes |
| Add/edit/retire books, copies, shelves | Yes | No |
| Manage members and users | Yes | No |
| Issue, return, renew any loan | Yes | Own loans only (renew/drop-off) |
| View/pay/waive fines | Yes | View own |
| Reserve books and track queue | Yes (on behalf) | Yes |
| Group borrowing and study circles | Full oversight | Create/join/request/cancel own |
| Lost/damaged resolution | Yes | Report own |
| Book requests: decide purchase list | Yes | Submit/upvote |
| Reading challenges: create/edit | Yes | Enroll/progress/certificate |
| Notices/events: publish/RSVP management | Yes | Read/RSVP |
| Trust recalculation/adjustment | Yes | View own |
| Digital card verify/regenerate | Yes | View own |
| Reading streaks, badges, leaderboard | Recalculate/oversee | View own + compete |
| Wishlist and availability alerts | Trigger/manage alerts | Save books + receive alerts |
| QR check-in / check-out | Scan and transact | View own QR code |
| Book condition logs and repair flags | Record/manage | Conditions visible on own loans |
| Fine waiver credits and decisions | Grant/approve/reject | Earn credits + request waivers |
| Reviews and ratings | Moderate/hide | Rate and review borrowed books |
| Swap/donation corner | Approve and catalog | List books |
| Reading lists and course packs | Create/manage | Reserve whole lists |
| Due-date reminders | Generate/send/skip | View + one-click renew |
| Personal reading dashboard and PDF | Full reports | Own report download |
| Study-room seats | Release/expire/oversee | Book + check in |
| Demand heatmap and snapshots | Yes | No |
| Theme and language preferences | Yes | Yes |
| Audit trail and CSV | Yes | No |
| Reports and dashboard | Full | Own data |

Advanced modules add a `faculty` role. Faculty may author course reading lists, save research sources, suggest acquisitions, register for events, submit helpdesk tickets, and use learner-facing digital resources. Faculty cannot manage users, circulation, catalogue records, kiosk terminals, or inventory audits. Admin/librarian retain every permission.

---

## 4. Database schema highlights

### Core tables

`users`, `sessions`, `password_reset_tokens`, `categories`, `publishers`, `shelves`, `books`, `book_copies`, `members`, `loans`, `reservations`, `fines`, `settings`, `audit_logs`.

### Differentiator tables and views

| Feature | Tables / views |
| --- | --- |
| Shelf locator | `shelves` (`floor`, `zone`, `aisle`, `map_row`, `map_col`), `books.shelf_row`, `books.shelf_level`, `book_copies.shelf_row`, `book_copies.shelf_level` |
| Mood finder | `mood_profiles` (seeded JSON rules), `books.tags`, `books.pages`, `books.description`, `books.reading_level` |
| Book passport | `v_copy_passport`, `v_book_passport` |
| Group borrowing | `borrow_groups`, `borrow_group_members`, `group_borrow_requests`, `notifications`, `loans.group_request_id` |
| Trust borrowing limits | `members.trust_points`, `members.trust_tier`, `settings.trust_limit_*`, `settings.trust_threshold_*`, `settings.trust_points_*`, `audit_logs` |
| Lost/damaged workflow | `lost_book_reports`, `books.price`, `fines` |
| Digital card | `digital_cards`, `members.membership_expires_at` |
| Offline sync | `sync_events` |
| Book requests | `book_requests`, `book_request_votes` |
| Reading challenges | `reading_challenges`, `challenge_enrollments` |
| Notices/events | `notices`, `event_rsvps` |
| Drop-box returns | `loans.dropbox_status`, `loans.dropbox_at`, `loans.dropbox_notes`, `settings.dropbox_grace_hours` |
| Reading streaks & badges | `reading_streaks`, `badges`, `member_badges`, `settings.streak_badge_*` |
| Wishlist alerts | `wishlists`, `wishlist_alerts` |
| QR transactions | `qr_scans`; payloads from `book_copies.barcode` and `members.membership_no` |
| Book condition | `book_conditions`, `book_copies.condition_grade`, `needs_repair`, `needs_replacement`, `loans.issue_condition`, `loans.return_condition_grade` |
| Fine forgiveness | `fine_waiver_credits`, `fine_waiver_requests`, `settings.waiver_credit_*` |
| Reviews | `book_reviews` |
| Swap & donation | `community_books` |
| Reading lists | `reading_lists`, `reading_list_items`, `reading_list_reservations` |
| Due reminders | `due_reminders` |
| Reading report | `reading_report_exports` |
| Study rooms | `study_rooms`, `study_seats`, `study_bookings`, `settings.study_checkin_grace_minutes` |
| Heatmap | `heatmap_snapshots` |
| Preferences | `user_preferences` |

### Advanced module tables

Applied by `db/migrations/*.sql` after the base schema:

| Feature | Tables |
| --- | --- |
| Courses | `academic_programs`, `courses`, `course_enrollments`, `course_reading_assignments`, `reading_progress`, extended `reading_lists` |
| Research | `research_projects`, `research_sources`, `research_notes`, `research_bookmarks` |
| Inter-library | `institutions`, `library_branches`, `consortium_memberships`, `lending_policies`, `resource_sharing_requests`, `resource_transfers` |
| Kiosk | `kiosk_terminals`, `kiosk_sessions`, `kiosk_transactions`, `kiosk_errors` |
| Inventory audit | `inventory_audits`, `inventory_scan_lines`, `inventory_findings` |
| Digital resources | `digital_resources`, `digital_licenses`, `digital_access_grants`, `digital_viewer_sessions` |
| Acquisitions | `suppliers`, `acquisition_budgets`, `acquisition_requests`, `purchase_orders`, `purchase_order_items`, `receiving_records` |
| Equipment | `equipment_categories`, `equipment_assets`, `equipment_loans` |
| Events | `events`, `event_registrations`, `event_announcements` |
| Helpdesk | `helpdesk_tickets`, `helpdesk_comments`, `helpdesk_assignments` |
| Appeals | `renewal_requests`, `fine_appeals` |
| Accessibility | `accessibility_preferences`, `accessible_formats` |
| Occupancy | `occupancy_snapshots`, `occupancy_sensor_readings` |
| Donations | `donation_offers`, `donation_inspections`, `exchange_transactions`, `donated_inventory` |
| Privacy | `reading_history_visibility`, `data_retention_policies`, `data_deletion_requests`, `sensitive_access_logs` |

Key design points:

- Books are soft-retired with `books.is_active`; circulation history is preserved.
- MySQL triggers keep `books.available_copies` automatic when copy status changes.
- `fines` has a unique `(loan_id, reason)` key preventing duplicate automatic late fines.
- `reservations.position` and row locks maintain the queue; `expires_at` handles ignored ready holds.
- `audit_logs.details` is JSON; staff actions and trust changes are recorded there.
- Trust limits default to 2 → 3 → 5 → 8 as points rise; late/lost returns deduct points.
- Drop-box loans pause late-fine accrual and remove an unpaid late fine until staff verifies the return.

### Settings keys

| Key | Default | Purpose |
| --- | --- | --- |
| `late_fee_per_day` | `0.50` | Late fee per overdue day |
| `loan_period_days` | `14` | Default issue period |
| `max_loans_per_member` | `5` | Legacy fallback limit |
| `max_renewals` / `renewal_days` | `2` / `7` | Renewal rules |
| `damage_fine_amount` / `loss_fine_amount` | `10.00` / `50.00` | Flat fines |
| `reservation_ttl_hours` | `48` | Ready-reservation expiry |
| `trust_limit_new|trusted|gold|platinum` | `2|3|5|8` | Tier-based borrowing limits |
| `trust_threshold_trusted|gold|platinum` | `3|8|15` | Tier upgrade points |
| `trust_points_on_time|late|lost` | `1|-2|-3` | Return outcomes |
| `dropbox_grace_hours` | `0` | Grace after drop-off before fines resume |
| `waiver_credit_early_amount` / `waiver_credit_donation_amount` | `2.00` / `5.00` | Credits earned for early returns and approved donations |
| `study_checkin_grace_minutes` | `15` | Auto-release window for study seats |
| `streak_badge_bookworm_weeks` / `streak_badge_ontime_returns` / `streak_badge_genres` | `4` / `5` / `3` | Badge thresholds |

---

## 5. API endpoint list

Base: `/api`. Protected routes require `Authorization: Bearer <token>`.

### Authentication and core

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | Public | Register a member |
| POST | `/auth/login` | Public | Sign in, returns JWT |
| POST | `/auth/logout` | Auth | Revoke current session |
| GET | `/auth/me` | Auth | Current user + member profile |
| POST | `/auth/forgot-password` | Public | Create a 1-hour reset token |
| POST | `/auth/reset-password` | Public | Reset password |
| GET | `/users` / `POST /users` | Admin | List / create users |
| GET/PATCH | `/users/:id` | Admin | Read / update user |
| GET | `/lookups/:type` | Auth | `categories`, `publishers`, `shelves` |
| POST | `/lookups/:type` | Staff | Create lookup value |

### Books, members, circulation

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| GET | `/books` | Auth | Search/filter/paginate; supports discovery fields |
| GET | `/books/:id` | Auth | Book details + copies |
| POST / PATCH / DELETE | `/books`, `/books/:id` | Staff | Create / edit / retire |
| POST | `/books/:id/copies` | Staff | Add copies |
| PATCH / DELETE | `/books/:id/copies/:copyId` | Staff | Edit / remove copy |
| GET | `/members` | Staff | List/filter members |
| POST | `/members` | Staff | Create member + account |
| GET/PATCH | `/members/:id` | Staff | Read / edit member |
| PATCH | `/members/:id/deactivate` | Staff | Deactivate member + login |
| GET | `/members/:id/history` | Staff | Borrowing history |
| GET | `/loans` | Staff | List/filter loans |
| GET | `/loans/:id` | Staff or owner | Loan details |
| POST | `/loans` | Staff | Issue book; stock and trust limit enforced |
| POST | `/loans/:id/return` | Staff | Return; fines + trust outcome |
| POST | `/loans/:id/renew` | Staff or owner | Renew active loan |
| GET | `/loans/mine` | Member | Own loans |
| GET | `/reservations` | Staff / own | Queue list |
| POST | `/reservations` | Member / staff | Reserve unavailable book |
| POST | `/reservations/:id/cancel` | Staff or owner | Cancel and release copy |
| POST | `/reservations/:id/fulfill` | Staff | Issue held copy |
| GET | `/fines` / `/fines/mine` | Staff / own | Fine lists |
| POST | `/fines/accrue` | Staff | Recalculate overdue fines |
| POST | `/fines/:id/pay` / `/waive` | Staff | Settle fine |
| GET | `/reports/overdue` | Staff | Overdue books |
| GET | `/reports/most-borrowed` | Staff | Popular titles |
| GET | `/reports/fines` / `/reports/fines.csv` | Staff | Fine collection + CSV |
| GET | `/dashboard` | Auth | Role-aware counters and activity |
| GET | `/health` | Public | Database health |

### Differentiator APIs

| Feature | Endpoints |
| --- | --- |
| Shelf locator | `GET /locator/shelves`, `GET /locator/search`, `GET /locator/copies/:copyId` |
| Mood finder | `GET /discover/moods`, `GET /discover/recommendations?mood=&limit=` |
| Book passport | `GET /passport/books/:id`, `GET /passport/copies/:copyId`, `GET /passport/popular` |
| Study circles | `GET/POST /groups`, `GET/DELETE /groups/:id`, `POST /groups/:id/members`, `DELETE /groups/:id/members/:userId`, `POST /groups/:id/requests` |
| Group requests | `GET /group-requests`, `POST /group-requests/:id/approve`, `/decline`, `/cancel` |
| Notifications | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` |
| Trust limits | `GET /trust/me`, `GET /trust/members`, `GET /trust/members/:memberId`, `POST /trust/members/:memberId/adjust`, `POST /trust/recalculate` |
| Lost/damaged | `GET /lost-reports`, `GET /lost-reports/mine`, `POST /lost-reports`, `GET /lost-reports/:id`, `PATCH /lost-reports/:id/resolve`, `POST /lost-reports/:id/complete` |
| Drop-box | `GET /loans/dropbox`, `POST /loans/:id/drop-off`, `POST /loans/:id/verify-drop`, `POST /loans/:id/cancel-drop` |
| Digital card | `GET /card/me`, `GET /card/verify/:uuid`, `POST /card/regenerate` |
| Offline sync | `GET /sync/status`, `POST /sync/events` |
| Book requests | `GET /book-requests`, `GET /book-requests/to-buy`, `POST /book-requests`, `POST /book-requests/:id/vote`, `PATCH /book-requests/:id/status`, `DELETE /book-requests/:id` |
| Challenges | `GET /challenges`, `GET /challenges/mine`, `GET /challenges/:id`, `POST /challenges`, `POST /challenges/:id/enroll`, `POST /challenges/:id/certificate`, `PATCH /challenges/:id` |
| Notices/events | `GET /notices`, `GET /notices/events`, `POST /notices`, `PATCH /notices/:id`, `DELETE /notices/:id`, `POST /notices/:id/rsvp` |
| Audit trail | `GET /audit`, `GET /audit/export.csv`, `GET /audit/:id` |

### Smart library APIs

| Feature | Endpoints |
| --- | --- |
| Streaks & badges | `GET /streaks`, `GET /streaks/me`, `GET /streaks/badges`, `GET /streaks/leaderboard?month=`, `POST /streaks/recalculate` |
| Wishlist | `GET /wishlist`, `POST /wishlist`, `DELETE /wishlist/:bookId`, `GET /wishlist/alerts`, `POST /wishlist/check` |
| QR check-in/out | `GET /qr/code/:type/:id`, `POST /qr/resolve`, `POST /qr/issue`, `POST /qr/return` |
| Book condition | `GET /conditions`, `GET /conditions/:copyId`, `POST /conditions/log`, `POST /conditions/:copyId/flags`, `POST /conditions/:copyId/repair` |
| Fine forgiveness | `GET /waivers`, `GET /waivers/credits`, `POST /waivers/credits`, `POST /waivers/requests`, `POST /waivers/earn/early/:loanId`, `POST /waivers/:id/decide` |
| Reviews | `GET /reviews`, `GET /reviews/mine`, `GET /reviews/popular`, `GET /reviews/book/:bookId`, `POST /reviews`, `PATCH /reviews/:id`, `PATCH /reviews/:id/status`, `DELETE /reviews/:id` |
| Swap & donation | `GET /community-books`, `GET /community-books/mine`, `POST /community-books`, `PATCH /community-books/:id/status` |
| Reading lists | `GET /reading-lists`, `GET /reading-lists/:id`, `POST /reading-lists`, `PATCH /reading-lists/:id`, `POST /reading-lists/:id/items`, `DELETE /reading-lists/:id/items/:itemId`, `POST /reading-lists/:id/reserve-all` |
| Due reminders | `GET /reminders`, `GET /reminders/due`, `POST /reminders/generate`, `POST /reminders/:id/send`, `POST /reminders/:id/skip`, `POST /reminders/:id/renew` |
| Reading dashboard | `GET /reading-dashboard?year=`, `GET /reading-dashboard/report.pdf?year=` |
| Study rooms | `GET /study/rooms`, `GET /study/availability`, `GET /study/mine`, `GET /study`, `POST /study/bookings`, `POST /study/:id/check-in`, `POST /study/:id/cancel`, `POST /study/:id/release`, `POST /study/expire` |
| Heatmap | `GET /heatmap`, `POST /heatmap/snapshot` |
| Preferences | `GET /preferences`, `PUT /preferences` |

### Advanced academic & operations APIs

Full endpoint/role detail is in [ADVANCED_MODULES.md](./ADVANCED_MODULES.md).

| Feature | Endpoints |
| --- | --- |
| Course reading lists | `GET/POST /courses`, `GET/POST /courses/programs`, `GET /courses/me/books`, `POST /courses/:id/enroll`, `POST /courses/:id/reading-list`, `GET /courses/:id`, `GET /courses/:id/progress`, `PATCH /courses/progress/:bookId` |
| Research workspace | `GET/POST /research/projects`, `GET/POST /research/sources`, `PATCH /research/sources/:sourceId/verify`, `GET/POST /research/notes`, `GET/POST /research/bookmarks`, `GET /research/citations/:sourceId`, `POST /research/citations/export` |
| Inter-library sharing | `GET/POST /interlibrary/institutions`, `GET/POST /interlibrary/branches`, `GET/POST /interlibrary/memberships`, `GET/POST /interlibrary/policies`, `GET/POST /interlibrary/requests`, `POST /interlibrary/requests/:id/decide`, `/transfer`, `/return` |
| Self-service kiosk | `GET /kiosk/terminals`, `POST /kiosk/sessions`, `POST /kiosk/sessions/:id/close`, `POST /kiosk/issue`, `POST /kiosk/return`, `GET /kiosk/transactions`, `GET /kiosk/errors` |
| Inventory audit | `GET/POST /inventory-audits`, `GET /inventory-audits/:id`, `POST /inventory-audits/:id/scans`, `POST /inventory-audits/:id/analyze`, `GET /inventory-audits/:id/findings`, `POST /inventory-audits/findings/:id/verify`, `GET /inventory-audits/:id/report.csv` |
| Digital resources | `GET/POST /digital-resources`, `GET /digital-resources/:id`, `GET /digital-resources/:id/viewer`, `POST /digital-resources/:id/license`, `POST /digital-resources/:id/access`, `POST /digital-resources/sessions/:id/close` |
| Acquisitions | `GET/POST /acquisitions/suggestions`, `GET /acquisitions/requests`, `POST /acquisitions/requests/:id/review`, `/approve`, `GET/POST /acquisitions/suppliers`, `GET/POST /acquisitions/budgets`, `GET/POST /acquisitions/purchase-orders`, `GET/POST /acquisitions/receiving`, `GET /acquisitions/report`, `GET /acquisitions/report.csv` |
| Equipment lending | `GET/POST /equipment/categories`, `GET/POST /equipment/assets`, `GET /equipment/assets/:id/history`, `POST /equipment/assets/:id/issue`, `GET /equipment/loans`, `POST /equipment/loans/:id/return`, `GET /equipment/overdue` |
| Events & workshops | `GET/POST /events`, `GET /events/:id`, `POST /events/:id/register`, `POST /events/:id/attendance`, `GET/POST /events/:id/announcements`, `GET /events/:id/report`, `GET /events/:id/report.csv` |
| Helpdesk | `GET /helpdesk/categories`, `GET/POST /helpdesk/tickets`, `GET /helpdesk/tickets/:id`, `POST /helpdesk/tickets/:id/comments`, `POST /helpdesk/tickets/:id/assign`, `PATCH /helpdesk/tickets/:id/status` |
| Renewal & fine appeals | `GET /appeals/policy`, `GET/POST /appeals/renewals`, `GET/POST /appeals/fines`, `POST /appeals/renewals/:id/decide`, `POST /appeals/fines/:id/decide` |
| Accessibility | `GET/PUT /accessibility/preferences`, `GET/POST /accessibility/formats` |
| Occupancy | `GET /occupancy`, `GET /occupancy/report.csv`, `GET /occupancy/:roomId`, `POST /occupancy/check-in`, `POST /occupancy/sensors`, `POST /occupancy/snapshots` |
| Donations | `GET/POST /donations/offers`, `GET /donations/inspections`, `POST /donations/offers/:id/inspect`, `/decide`, `/add-inventory`, `POST /donations/exchange`, `GET /donations/inventory` |
| Privacy governance | `GET/PUT /privacy/visibility`, `GET/POST /privacy/policies`, `GET/POST /privacy/deletion-requests`, `POST /privacy/deletion-requests/:id/decide`, `POST /privacy/sensitive-access`, `GET /privacy/sensitive-access` |

---

## 6. Frontend pages and the 27-feature suite

| # | Feature | Frontend page | What it does |
| --- | --- | --- | --- |
| 1 | Where Is My Book? | `/locator` | Interactive 8-column floor map, shelf click-to-filter, exact row/level, availability, copy lookup. |
| 2 | Mood-Based Finder | `/discover` | Rule-based suggestions from seeded mood profiles using tags, categories, page range, availability, and reason scores. |
| 3 | Book Passport | `/passport` | Reader count, total loans, total/average reading days, and copy-by-copy journey. |
| 4 | Group Borrowing | `/groups` | Study circles, members, leader actions, shared borrow requests, staff approval/decline, member notifications. |
| 5 | Trust Borrowing Limits | `/trust` | Tier progress, points to next tier, staff adjustment/recalculation, limits applied on issue. |
| 6 | Lost/Damaged Workflow | `/lost-reports` | Report a copy, replacement or pay-price resolution, waive, completion, and fine linkage. |
| 7 | Reserve Queue Position | `/reservations` | Position, notified/ready state, ETA context from average loan duration; existing base page extended by backend fields. |
| 8 | Offline Mode | `/offline` | PWA app shell, cached catalogue in localStorage, offline action queue, replay and `/sync/events` log. |
| 9 | Digital Library Card | `/card` | QR payload, expiry, borrow limit, active loans, copy/print, staff verification and regeneration. |
| 10 | Book Request Box | `/requests` | Member submissions/upvotes, staff “To Buy” ranking, status decisions. |
| 11 | Reading Challenges | `/challenges` | Staff-created goals/durations/rewards, recalculated progress bars, completion certificates. |
| 12 | Notice Board & Events | `/notices` | Announcements, new arrivals, clubs/talks, RSVPs, pinned notices, staff publishing. |
| 13 | Audit Trail | `/audit` | Filterable actor/action/entity log with details and CSV export. |
| 14 | Return Drop-Box | `/dropbox` | After-hours drop-off, fines paused, staff verification queue and condition capture. |

### 13 smart-library features

| # | Feature | Frontend page | What it does |
| --- | --- | --- | --- |
| 1 | Reading Streaks & Badges | `/streaks` | Weekly streak tracking, badge progress, monthly leaderboard, staff recalculation. |
| 2 | Wishlist Availability Alerts | `/wishlist` | Save books, receive in-app alerts on return, alert history, staff alert check. |
| 3 | QR Check-in/Check-out | `/qr-scan` | Camera/manual QR scanning, identity resolution, instant issue/return, printable QR panels. |
| 4 | Book Condition Tracking | `/conditions` | Grade at issue/return/inspection, repair/replacement flags, condition timeline. |
| 5 | Fine Forgiveness | `/waivers` | Earn credits from early returns/donations, request waivers, staff approve/reject. |
| 6 | Community Reviews | `/reviews` | Rate borrowed books, average ratings, Most Loved shelf, staff moderation. |
| 7 | Swap & Donation Corner | `/community` | Member listings, staff approval, add-to-catalog with donation credit. |
| 8 | Reading Lists & Course Packs | `/reading-lists` | Curated lists, item manager, one-click reserve-all for unavailable titles. |
| 9 | Smart Due Reminders | `/reminders` | 3-day/1-day/due-date reminders, one-click renewal when unreserved. |
| 10 | Personal Reading Dashboard | `/reading-dashboard` | Yearly books/pages/genres/on-time rate, monthly chart, PDF report download. |
| 11 | Silent Study Rooms | `/study` | Seat booking, availability grid, 15-minute check-in grace, staff release/expire. |
| 12 | Popularity Heatmap | `/heatmap` | Category/book demand scores, reservation and wishlist signals, buy-more suggestions. |
| 13 | Dark Mode & Language | `/settings` | Light/dark theme and English/Spanish labels persisted to `user_preferences`. |

### 15 advanced academic & operations modules

| Module | Page | Summary |
| --- | --- | --- |
| Course reading lists | `/courses` | Programs, enrollments, required/recommended assignments, availability and completion. |
| Research workspace | `/research` | Projects, sources, notes, bookmarks, verified APA/MLA/IEEE citations. |
| Inter-library sharing | `/interlibrary` | Institutions, branches, policies, borrowing requests, transfers, returns. |
| Self-service kiosk | `/kiosk` | Staff kiosk sessions, QR/RFID-assisted issue/return, transaction and error logs. |
| Inventory audit | `/inventory-audit` | Batch shelf scanning, missing/misplaced/duplicate/category findings, verification, CSV. |
| Digital resources | `/digital-resources` | Licensed metadata, access grants, expiry/concurrency checks, viewer sessions. |
| Acquisitions | `/acquisitions` | Suggestions, approval, suppliers, budgets, purchase orders, receiving, catalog creation. |
| Equipment lending | `/equipment` | Asset condition, availability, issue/return, due dates and overdue states. |
| Events & workshops | `/events` | Registration, attendance, capacity/waitlist, announcements, participation reports. |
| Helpdesk | `/helpdesk` | Tickets, categories, priorities, assignment, comments, resolution tracking. |
| Renewals & appeals | `/appeals` | Policy-based renewal and fine disputes with staff decisions and explanations. |
| Accessibility | `/accessibility` | Font/contrast/TTS/keyboard preferences and accessible-format metadata. |
| Occupancy | `/occupancy` | Privacy-safe aggregate study-area availability with estimated flags. |
| Donations | `/donations` | Donation offers, inspection/approval, exchanges, separate donation inventory. |
| Privacy | `/privacy` | Visibility choices, retention/deletion requests, sensitive-access audit trail. |
| Module directory | `/advanced` | Role-aware index of all advanced modules with priority labels. |

Base pages: `/dashboard`, `/books`, `/members`, `/loans`, `/my-loans`, `/reservations`, `/fines`, `/reports`, `/users`, plus login/register/forgot-password.

---

## 7. Validation and error handling

- Every request body/param goes through `express-validator`.
- Validation failures return `400 BAD_REQUEST` with a field-level `details` array.
- Auth failures return `401`; permission failures return `403`.
- Duplicates and FK conflicts return `409`.
- Business conflicts (no stock, trust limit reached, already reserved, inactive member) return `409` with clear messages.
- Unexpected errors are logged server-side and returned as a generic `500`.
- The frontend surfaces errors through a toast system and inline field errors.

---

## 8. Verification performed

- Backend: all JavaScript source files pass `node --check`; the app module imports successfully with an explicit `JWT_SECRET`; unknown routes return structured 404 and protected routes return structured 401.
- Tests: `npm test` passes 97/97 `node:test` cases, covering role boundaries, pure policy helpers for all 15 advanced modules, CSV formula neutralization, PII redaction, reset-token invalidation, reset-link fragment handling, rate limiting, and fail-closed configuration.
- Frontend: `npm run build` completes successfully; the build now also validates navigation icon imports.
- Dependencies: backend production audit reports 0 vulnerabilities; frontend reports 2 moderate React Router SSR-hydration advisories whose fix is a breaking major upgrade.
- Live MySQL migration/HTTP workflow, SMTP delivery, and hardware/external-service integrations were not exercised here; see [ADVANCED_MODULES.md](./ADVANCED_MODULES.md) and `../docs/PRODUCTION_READINESS.md`.
- No commits or pushes were made.

To verify after changes:

```bash
cd backend
node --check src/app.js
npm test
npm run migrate
npm run dev

cd ../frontend
npm run build
```
