# Production readiness report

Audit and hardening date: 2026-11-28. Scope: the three independent applications in this workspace — the root FastAPI library desk, `fullstack-lms/` (React + Express + MySQL), and `lms/` (Learnwell) — plus workspace configuration and archives. `outputs/` and `work/` are archived copies, not runtime dependencies, and were not hardened.

Nothing was deployed and no live infrastructure, production database, or DNS was changed. No destructive migration was run. No secret value is reproduced in this report.

## 1. Condition at the start of this pass

| Check | Baseline result |
|---|---|
| Root Python suite | 29 passed, 1 Starlette/httpx TestClient deprecation warning |
| Root Alembic | `0009_profile_image` at head; `alembic check` reported no model drift |
| Express suite | 88 passed, 0 failed |
| Frontend production build | passed |
| Backend `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| Frontend `npm audit --omit=dev --audit-level=high` | 2 moderate React Router advisories (SSR hydration only) |
| `lms/` import | failed: missing `itsdangerous` in the local venv, then wrong template/static paths; the dependency was already declared and has since been installed locally |

Three release-blocking defects were verified before any edits: unauthenticated password-reset token disclosure in the Express API, a source-known JWT fallback secret, and an undefined `Flame` icon in the React navigation module. A separately verified root-app defect made `/copy/{barcode}` and `/c/{copy_id}` raise `UnboundLocalError`.

The complete issue inventory, including items that remain open, is in `docs/PRIORITIZED_ISSUE_REPORT.md`.

## 2. Issues found and fixed

### CRITICAL

| ID | Fix |
|---|---|
| C1 | `fullstack-lms/backend/src/controllers/auth.controller.js` no longer returns reset tokens in API responses. Tokens are delivered by a real SMTP mailer (`src/services/mailer.js`) using a signed reset link; when SMTP is not configured in development the link is printed to the API console and the response says so explicitly. Production startup now requires SMTP settings and a public HTTPS app URL. |
| C2 | `lms/app/main.py` requires an explicit `LMS_SECRET_KEY` (32+ characters in production) and uses `LMS_ENVIRONMENT`/`APP_ENV` instead of the Node-specific `NODE_ENV`. |
| C3 | `fullstack-lms/frontend/src/config/navigation.js` imports `Flame`. `npm run build` now runs `scripts/check-navigation.mjs`, which fails if any navigation icon reference is not imported — the production build previously did not catch this. |

### HIGH

| ID | Fix |
|---|---|
| H1 | `app/routes/smart.py` builds the location string before escaping; copy landing pages render instead of raising `UnboundLocalError`. |
| H2 | `app/config.py` adds `COOKIE_SECURE` (secure by default) and rejects `COOKIE_SECURE=false` with an HTTPS public URL. All `set_cookie`/`delete_cookie` calls now use the setting. `app/main.py` accepts the configured `PUBLIC_BASE_URL` as the CSRF origin in addition to the ASGI request origin, so TLS-terminating proxies do not cause false 403s. |
| H3 | `event.service.js` returns only counts plus the viewer's own registration to non-staff; names, emails, roles, membership numbers, and private notes remain available to staff and to the CSV report routes, which are staff-only. |
| H4 | `group.service.js` requires membership for group detail and returns allow-listed member/request fields to non-staff; emails, student IDs, phones, and private request notes are removed from those responses. |
| H5 | `auth.model.js` adds `invalidateResetTokensForUser`; a successful reset revokes every outstanding token for the account. `auth.controller.js` calls it inside the reset transaction. |
| H6 | `rate-limit.js` adds a strict 5/hour registration limiter and a 600/15-minute global API backstop; both are wired into the auth router and Express app. |
| H7 | Password recovery is now functional: the frontend requests a link, the backend emails a real token link, and `/forgot-password#token=…` pre-fills the reset form (fragment avoids server logs/referrers). No token is exposed in an API response. |
| H8 | `lms/app/main.py` points templates and static files at `lms/app/` (application assets) while keeping `lms/` for the database and uploads. The app imports and serves `/login` and `/health`. |
| H9 | The Learnwell same-origin check now covers every state-changing request, including unauthenticated login posts, and accepts `LMS_PUBLIC_URL` behind a proxy. Login attempts are bounded per client (5 per 15 minutes) with `Retry-After`. |
| H10 | `fullstack-lms/frontend/src/api/client.js` defaults production builds to same-origin `/api` instead of `localhost:4000`; `ReadingDashboard.jsx` reuses that shared constant. |

### MEDIUM / LOW also addressed

- Root: notification preference is now honoured when a reservation becomes ready; review social-sharing profiles are looked up by `member_id`; catalog search no longer performs two queries per candidate title and correctly counts all available copies; query lengths are bounded on two search routes; member/book/copy forms use API-equivalent validation; error redirects are URL-encoded; login responses are built with `JSONResponse`; unexpected exceptions are logged; softcopy download requires an **active** loan.
- Express: CSV exports prefix formula-leading cells with an apostrophe (`src/utils/csv.js`), preventing spreadsheet formula injection.
- Learnwell: blank names are rejected, upload writes are transactional with old-file cleanup only after a successful commit, and file downloads are restricted to recognised roles.
- Documentation: `.env.example` files and both READMEs now describe explicit JWT secrets, SMTP reset delivery, and the same-origin production API default. `docs/PRODUCTION_READINESS.md` no longer claims the npm registry was unreachable or that `itsdangerous` was undeclared.

## 3. Security assessment

- **Secrets:** no tracked secret was found; the root `.env` is ignored. JWT/session secrets are now explicit in every environment; development placeholders are rejected in production. SMTP credentials stay in environment variables.
- **Authentication:** reset tokens are 256-bit random, stored only as SHA-256 hashes, expire in one hour, and all are invalidated on a successful reset. Sessions are revoked on password change. Root cookies remain `HttpOnly` + `SameSite=Lax`, with `Secure` controlled by `COOKIE_SECURE`.
- **Authorization:** core role checks were already present and were not weakened. Event and group detail endpoints now enforce viewer-based disclosure instead of relying on the client to hide fields. Group detail denies non-members. Report/CSV endpoints remain staff-only.
- **CSRF:** both server-rendered apps validate the browser origin; the root app also accepts the configured public origin behind TLS proxies. The Express API uses bearer tokens rather than ambient cookies.
- **Abuse:** login, password, registration, and global rate limits are in place. No SQL injection, stored/reflected XSS in templates or React, path traversal in uploads, or exposed tracked secrets were found.
- **Known residual risk:** the React client stores its bearer token in `localStorage`; a script-injection flaw would allow token theft. React escaping and Helmet reduce but do not eliminate this. Migrating to `HttpOnly` cookies with CSRF protection is a coordinated change and remains a documented pre-release decision for higher-risk deployments. Two moderate React Router advisories relate to SSR error hydration; this app uses client-side routing only. A breaking major upgrade to `react-router-dom@7` was not applied without a migration decision.

## 4. Database and backend

- Root Alembic remains at `0009_profile_image` with no model drift; no migration was executed. Migration replay against a live PostgreSQL/MySQL target is still a release gate.
- Express migrations and seed are unchanged in behaviour apart from configuration; the seed still requires `SEED_PASSWORD` and must not be run against a production database.
- `lms/` still creates SQLite tables at import and has no versioned migrations, durable storage, or backup path. It remains a local MVP pending that work.
- Concurrency of read-then-write circulation and booking rules was not load-tested; the PostgreSQL booking-concurrency gap documented in the README remains open.

## 5. Frontend and UI

- The undefined navigation icon is fixed and guarded by a build-time check.
- Event and group detail views now work with redacted API responses; staff retain the full participant/member views.
- Password recovery uses a delivered link and no longer asks users to paste a token returned by the API.
- Production API defaults to same-origin `/api`; set `VITE_API_URL` explicitly for a split origin.
- Remaining non-blocking UI work: service worker cache versioning, consistent busy/error states on a few pages, keyboard access on clickable rows, form ARIA attributes, profile-menu focus handling, mobile search access, dark-theme contrast, SVG-only PWA icons, and static demo strings on `Advanced.jsx`/`Offline.jsx`.

## 6. Performance

- Root catalog search now uses one query for candidate copies and one aggregate query for availability instead of two queries per title.
- A per-IP global API limiter prevents unbounded request volume; the registration limiter avoids unauthenticated bcrypt floods.
- No load test was run. Response-time targets, connection pool sizing, and cache behaviour under realistic traffic remain unverified.

## 7. Actual verification results (after fixes)

| Check | Result |
|---|---|
| Root `.\.venv\Scripts\python.exe -m pytest -q` | **39 passed**, 1 Starlette/httpx deprecation warning |
| Express `npm test` | **97 passed**, 0 failed |
| Express source syntax check (`node --check` on all `src/**/*.js`) | passed |
| Frontend `npm run build` (including navigation reference check: 45 icons verified) | passed |
| Backend `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| Frontend `npm audit --omit=dev --audit-level=high` | 2 moderate React Router advisories (SSR-only; breaking major upgrade deferred) |
| Root Alembic | unchanged: `0009_profile_image`; no migration applied |
| Learnwell import, `/health`, `/login`, origin rejection, login throttling, secret guard | covered by 4 new tests; all pass |
| Direct smoke of root `/copy/{barcode}` and `/c/{id}` | covered by 2 new tests; both render 200 with escaped content |

New regression coverage: `tests/test_hardening.py`, `tests/test_lms_hardening.py`, and `fullstack-lms/backend/test/security-hardening.test.js`. The Express test runner preloads a test-only secret (`test/setup.cjs`); deployments must still supply their own `JWT_SECRET`.

## 8. Remaining release blockers

These require decisions or infrastructure and were **not** completed here:

1. No live MySQL/PostgreSQL instance was available; migration replay, live auth/circulation integration, and backup restore are unverified.
2. No HTTPS origin, reverse proxy, SMTP provider, or hosting manifest was available. HTTPS cookie behaviour, deployed CORS, and password-reset email delivery cannot be confirmed until configured.
3. `lms/` needs versioned migrations, durable database/storage, backups, and a production operations path before it is anything more than a local MVP.
4. Browser E2E, mobile/tablet/desktop checks, accessibility audit, PWA scanner, and load testing were not run.
5. Circulation and fine policy values are deployment defaults, not stakeholder-approved policy.
6. Decide whether to accept the moderate React Router SSR advisories or fund the breaking `react-router-dom@7` migration; decide whether to move the React token out of `localStorage`.
7. Confirm production secrets, database grants, SMTP credentials, and public origins are supplied by the deployment platform and are absent from source control.

## 9. Deployment and recovery instructions

**Root library desk:** set `SECRET_KEY`, `DATABASE_URL`, `PUBLIC_BASE_URL=https://…`, and `COOKIE_SECURE=true` in the environment. Back up the database (`python scripts/backup_database.py`), apply `python -m alembic upgrade head`, then serve with `uvicorn app.main:app` behind a TLS proxy. Smoke-test login, a copy landing page, and a circulation transaction. Recovery: stop the app, restore the last verified backup to a separate location, reapply migrations up to the recorded revision, and restart. Do not overwrite a live database without a tested restore.

**Fullstack app:** provision MySQL 8 and a least-privilege account; set `JWT_SECRET` (32+ characters), `DB_*`, `CORS_ORIGIN` (HTTPS only), `SMTP_HOST/PORT/USER/PASSWORD/FROM`, and `PUBLIC_APP_URL`. Load `db/schema.sql`, run `npm run migrate`, build the frontend (default `/api` same-origin, or set `VITE_API_URL`), and deploy the API and static assets behind HTTPS with `/api` proxied to port 4000. Verify `/api/health`, login, a reset email end to end, role denials, and one circulation workflow. Recovery: snapshot the MySQL database before migrations, keep migration credentials separate, restore to a fresh database and replay migrations in order.

**Learnwell:** set `LMS_SECRET_KEY` and `LMS_ENVIRONMENT=production`, configure `LMS_PUBLIC_URL` to the HTTPS origin, and place the SQLite database/uploads on durable private storage. Do not use it for production records until versioned migrations and backups exist.

**Never** run a seed script against a populated production database, and never place secrets in tracked files.
