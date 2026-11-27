# Shelfwise / WCBT Library Management System (React + Express + MySQL)

This is a new, separately scaffolded implementation of the LMS. The original Python/FastAPI application in the repository root is untouched.

> **Status:** MySQL schema, Express REST API, React/Tailwind SPA, the 14 differentiator features, and 13 additional unique smart-library features are implemented. The schema has not been executed against a live MySQL server in this environment; run `mysql -u root -p < db/schema.sql` in your environment before starting the API.

---

## 1. Project folder structure

```text
fullstack-lms/
├── db/
│   └── schema.sql                 # MySQL 8 schema, tables, views, triggers, settings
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
JWT_SECRET=a-long-random-secret
PORT=4000
CORS_ORIGIN=http://localhost:5173,http://127.0.0.1:5173
```

API base URL: `http://localhost:4000/api`
Health check: `GET http://localhost:4000/api/health`

Default demo accounts (password `Library@123` unless `SEED_PASSWORD` is set):

| Email | Role |
| --- | --- |
| `admin@wcbt.edu` | Admin |
| `librarian@wcbt.edu` | Librarian |
| `faculty@wcbt.edu` | Faculty (course-pack author) |
| `member@wcbt.edu` | Member (student ID `WCBT-1001`) |

The seed also creates four located shelves, books with discovery metadata, a starter reading challenge, a welcome notice, demo reading streaks/badges, a wishlist, a course pack, a donated book listing, a sample review, and an active loan with smart due reminders.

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

- Backend: all JavaScript source files pass `node --check`; the app module imports successfully with a test `JWT_SECRET`; unknown routes return structured 404 and protected routes return structured 401.
- Frontend: `npm run build` completes successfully, including all base pages, 14 differentiators, and 13 smart-library feature pages.
- No commits or pushes were made.

To verify after changes:

```bash
cd backend
node --check src/app.js
npm run dev

cd ../frontend
npm run build
```
