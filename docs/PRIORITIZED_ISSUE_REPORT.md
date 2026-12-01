# Prioritized issue report

Inspection date: 2026-11-28. Scope: the three independent applications in this workspace (`app/` root FastAPI desk, `fullstack-lms/` React + Express + MySQL, `lms/` Learnwell LMS) plus workspace configuration and archives. Items marked *verified* were reproduced by reading code, running a command, or running a test in this workspace. Items marked *deployment-dependent* require a live environment to confirm.

Classification: **CRITICAL** = account takeover, data loss, or application failure before release; **HIGH** = major functional, access-control, or reliability defect; **MEDIUM** = significant quality/privacy/maintenance defect; **LOW** = minor improvement.

Final outcomes and verification results are recorded in `docs/PRODUCTION_READINESS.md`.

## Baseline verification (before fixes)

| Check | Result |
|---|---|
| Root Python suite (`python -m pytest -q`) | 29 passed, 1 Starlette/httpx deprecation warning |
| Root Alembic | `0009_profile_image` (head); `alembic check` reported no model drift |
| Express suite (`npm test`) | 88 passed, 0 failed |
| Frontend production build (`npm run build`) | passed |
| `npm audit --omit=dev --audit-level=high` (backend) | 0 vulnerabilities |
| `npm audit --omit=dev --audit-level=high` (frontend) | 2 moderate advisories in `react-router-dom`/`react-router`; fix requires major upgrade |
| `lms` import | failed: `itsdangerous` was absent from the local venv; after installing the already-declared dependency, failed again on wrong static/template paths |

## CRITICAL — all fixed and regression-tested

| ID | Issue | Status |
|---|---|---|
| C1 | `fullstack-lms/backend/src/controllers/auth.controller.js:108-112` returned a password-reset token to any unauthenticated caller when `NODE_ENV !== 'production'`, and `config/env.js:28` used a source-known JWT fallback secret. A deployment with missing/misspelled `NODE_ENV` allowed account takeover. | **Fixed.** Token disclosure removed; explicit JWT secret required in every environment; reset links delivered by SMTP with a development-only console fallback. Covered by `test/security-hardening.test.js`. |
| C2 | `lms/app/main.py:16-19` used a source-known session-secret fallback and gated production checks on the Node-specific `NODE_ENV`; an ordinary Python deployment could accept forged sessions. | **Fixed.** Explicit `LMS_SECRET_KEY` required; `LMS_ENVIRONMENT`/`APP_ENV` used. Covered by `tests/test_lms_hardening.py`. |
| C3 | `fullstack-lms/frontend/src/config/navigation.js:70` references `Flame` without importing it; the authenticated application shell throws at module evaluation. The production build does not catch unresolved identifiers. | **Fixed.** Icon imported and a build-time reference check added (`npm run check`, part of `npm run build`). |

## HIGH — all fixed and regression-tested

| ID | Issue | Status |
|---|---|---|
| H1 | `app/routes/smart.py:189-190` uses `loc` before assignment; `/copy/{barcode}` and `/c/{id}` always return HTTP 500. | **Fixed.** Covered by `tests/test_hardening.py`. |
| H2 | `app/main.py:33-59` compares CSRF origin with `request.base_url` only; behind a TLS-terminating proxy the configured public origin can mismatch. The root `.env` has `COOKIE_SECURE=false`, but `app/config.py` has no such setting, so the value is silently ignored. | **Fixed.** `COOKIE_SECURE` wired into all cookie writes with an HTTPS guard; configured public origin accepted by the CSRF check. Covered by `tests/test_hardening.py`. |
| H3 | `fullstack-lms/backend/src/routes/event.routes.js:19` + `event.service.js:58-70` expose all event registrants' names, emails, roles, membership numbers, and private notes to any signed-in user. | **Fixed.** Non-staff receive only counts and their own redacted registration; staff and staff-only CSV reports retain full data. |
| H4 | `fullstack-lms/backend/src/routes/group.routes.js:17` + `group.model.js:46-55` expose group members' emails, student IDs, phones, and private request notes. | **Fixed.** Non-members are denied; members/staff receive allow-listed fields. |
| H5 | `fullstack-lms/backend/src/controllers/auth.controller.js:116-128` marks only the submitted reset token used; other outstanding tokens for the same account remain valid. | **Fixed.** All outstanding tokens invalidated in the reset transaction. |
| H6 | `fullstack-lms/backend/src/routes/auth.routes.js:10` has no rate limiter on public registration while it performs bcrypt cost-12 hashing. | **Fixed.** 5/hour register limiter plus 600/15-minute global API limiter; verified with a live Express request test. |
| H7 | Production password recovery is nonfunctional: tokens are withheld in production and no mailer/delivery provider exists; the frontend depends on `devResetToken`. | **Fixed.** SMTP mailer, token link in `/forgot-password#token=…` (fragment is never sent to a server), generic response messages, and production config guard. Live email delivery still requires a real SMTP provider. |
| H8 | `lms/app/main.py:21-27,89` points templates/static at `lms/templates` and `lms/static`, but the files are in `lms/app/`; the app cannot start. | **Fixed.** App assets and data directories separated; import/login/health verified. |
| H9 | `lms/app/main.py:91-101` applies its same-origin check only when a session cookie exists, leaving `/login` POST unprotected; origin comparison also breaks behind a TLS proxy. | **Fixed.** All state-changing requests checked; public origin accepted; 5/15-minute login limiter added. |
| H10 | Fullstack frontend defaults to a localhost API URL at build time (`frontend/src/api/client.js:1`, `ReadingDashboard.jsx:9`), so a production build without `VITE_API_URL` calls the visitor's own machine. | **Fixed.** Production builds default to same-origin `/api`; `VITE_API_URL` remains an explicit override. |

## MEDIUM

- **Fixed:** root social-sharing profile lookup (`member_id`), reservation notification preferences, web form validation, catalog search query count and availability accuracy, search query length limits, manual JSON concatenation, unencoded redirects, exception logging, active-loan softcopy entitlement; Express CSV formula injection; Learnwell unlimited login attempts, extension-only upload checks, blank names, and role-restricted file downloads.
- **Open:** fullstack migration runner checksum/transaction handling; schema bootstrap for faculty/advanced modules; advisory-only privacy retention enforcement; no HTTP/DB integration tests; JWT in `localStorage`; two moderate React Router advisories requiring a breaking major upgrade.
- **Open (frontend):** unversioned cache-first service worker, inconsistent busy/error states, missing keyboard access on clickable rows and form ARIA attributes, profile-menu focus handling, mobile search access, dark-theme contrast, SVG-only PWA icons, static demo strings on `Advanced.jsx`/`Offline.jsx`.
- **Open (Learnwell):** no versioned migrations, durable storage, backups, or password recovery; no CSP.
- **Open (workspace):** archived copies under `outputs/`/`work/` still contain older vulnerable code and demo passwords; no hosting-specific deployment/rollback manifest; root test suite emits a Starlette/httpx deprecation warning.

## LOW

- Root `/health` discloses the schema revision; API docs are enabled by default; whitespace-only moderated content can be stored; login timing differs for unknown accounts; `rack` duplicates `aisle`; migrations 0001/0004/0007 use current model metadata instead of historical definitions.
- Fullstack Morgan `combined` logs query strings; expired session/reset rows are never cleaned up; `trust proxy` is unconditional.
- Node setup scripts do not check the Python version before installing dependencies.

## Explicitly not confirmed

SQL injection, stored/reflected XSS in Jinja or React, path traversal in uploads, missing authentication on Express routes, and exposed secrets in tracked files were **not** found. Concurrency behavior of read-then-write circulation/booking rules was not load-tested; PostgreSQL booking concurrency remains a documented gap.

## Remaining release gates (require external decision or infrastructure)

- No live MySQL/PostgreSQL instance, HTTPS origin, SMTP provider, browser E2E harness, or hosting manifest was available. Live migration replay, restore drill, load test, scanner/PWA test, and accessibility audit remain manual release gates.
- Circulation/fine policy values are deployment defaults, not stakeholder-approved policy.
- Advanced privacy retention enforcement and `lms/` production migrations/backups are not implemented by this hardening pass; they are documented as blockers.
- Decide whether to accept the moderate React Router SSR advisories or fund the breaking v7 migration, and whether to move the React token out of `localStorage`.
