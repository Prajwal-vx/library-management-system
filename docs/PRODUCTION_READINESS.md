# Production readiness audit

Audit date: 2026-11-28

## Project map

This repository contains three independent applications rather than one combined deployment:

- Root library desk: FastAPI, Jinja2, SQLAlchemy, Alembic, SQLite by default. It contains circulation, member/account pages, JSON APIs, smart-library modules, upload handling, and service-level tests.
- `fullstack-lms/`: React/Vite SPA, Express API, MySQL 8 schema and SQL migrations. It contains the broadest role-based workflow and feature test suite.
- `lms/`: a separate, smaller course/assignment LMS with its own database and uploads. It has its own setup guide and is not integrated with the other two apps.
- `outputs/` and `work/`: archival project exports and a recovery snapshot; they are not runtime dependencies.

No production hosting manifest is present. The root README documents root-app deployment; `fullstack-lms/README.md` documents the MySQL app. Neither application was connected to production infrastructure or a live MySQL service for this audit.

## Prioritized findings and changes

### HIGH — Shared sample credentials exposed in the fullstack login flow

The login page displayed staff/member demo identities and the seed script defaulted to `Library@123`, then printed that password. Removed the login shortcuts and hardcoded credential disclosure. The seed now stops unless `SEED_PASSWORD` is explicitly supplied and meets a minimum length, and it no longer prints the password. Sample catalogue/workflow records remain in the seed and must not be loaded into a production database.

### HIGH — Production configuration accepted development database/auth settings

The Express configuration previously allowed a development JWT fallback and defaulted the database account to `root`. Production startup now requires an explicitly supplied JWT secret of at least 32 characters, a non-root MySQL user with an explicit password, and non-localhost CORS origins. This is a guardrail; operators must still supply correct secrets and least-privilege grants.

### MEDIUM — Bearer tokens are stored in browser localStorage

The React client keeps JWTs in localStorage. Any successful script injection in the origin can read the token. Helmet and React's normal escaping reduce exposure but do not eliminate it. Consider migrating to short-lived, HttpOnly, Secure, SameSite cookies with CSRF protection before a high-risk public deployment; this requires coordinated frontend/backend changes and deployment-origin decisions.

### MEDIUM — MySQL integration and end-to-end behavior remain unverified

The Express test suite exercises pure policy helpers and role predicates, not live MySQL transactions or full browser workflows. The README states the schema has not been executed against a live MySQL instance in this environment. Before release, apply schema and migrations to a disposable MySQL 8 database, exercise registration/login/logout/reset, core circulation, role denial, reports, and account privacy with integration tests, then run browser checks at mobile/tablet/desktop sizes.

### MEDIUM — Recovery and operational controls need deployment-specific verification

The codebase documents backup concepts and migration commands but has no hosting-specific deployment or rollback manifest. Configure private durable storage, HTTPS, scheduled database backups, restore drills, application monitoring/log retention, and a release rollback procedure for the selected host. Confirm borrowing/fine policy with library stakeholders as the README requires.

### LOW — Root Python suite reports a dependency deprecation warning

The root test suite passes with a Starlette/httpx TestClient deprecation warning. Pin or upgrade the compatible test-client dependency pair when updating the root development dependencies, then rerun the suite.

### HIGH — Learnwell LMS has no production database migration path

The separate `lms/` app creates SQLite tables at import and has no versioned migration or production database configuration. Production startup now requires an explicit 32-character session secret and marks its session cookie Secure, but the app remains a local MVP until schema migrations, durable database/storage, backups, and deployment controls are added.

### HIGH — Learnwell session middleware dependency was undeclared

Importing the separate LMS failed because Starlette's session middleware requires `itsdangerous`, which was not listed in the root project dependencies. Added `itsdangerous` to the runtime dependency list. The installed environment does not contain it, and package installation could not be verified here.

## Verification performed

- Root Python tests: **29 passed**, 1 dependency deprecation warning.
- Fullstack backend tests: **88 passed**, 0 failed.
- Fullstack backend syntax check: passed (`npm run check`; checks the server entry point only).
- Fullstack frontend production build: passed after the login demo block was removed.
- Live database migration, API/MySQL integration, browser E2E, backup restore, load, HTTPS, CORS deployment, accessibility, and the separate `lms/` app workflows: **not verified**. Learnwell import/production startup also remains unverified pending installation of the newly declared dependency.
- `npm audit --omit=dev --audit-level=high` was attempted for both Node packages, but the environment could not resolve `registry.npmjs.org`; dependency vulnerabilities remain unverified.

## Release status

**Not production-ready yet.** The credential disclosure and unsafe Express production defaults identified here are fixed in source. The Learnwell app also has a production session-secret guard, but its SQLite auto-creation and missing migration/operations path keep it local-only. Live MySQL integration, deployment configuration, recovery, and end-to-end checks remain release gates. The root application is a separate viable local/deployment path, but still requires production PostgreSQL/HTTPS/storage/backup setup and stakeholder validation of circulation policy. Do not treat the archived copies under `outputs/` as hardened runtime applications.

## Fullstack deployment outline

1. Provision MySQL 8 and a dedicated application account with only required schema privileges; retain separate migration credentials if the hosting model supports them.
2. Load `fullstack-lms/db/schema.sql`, configure backend secrets and real frontend origin, then run the versioned migrations from `fullstack-lms/backend`.
3. Build the frontend with its production API URL, deploy the static assets and API behind HTTPS, and verify `/api/health`, authentication, role checks, and core circulation.
4. Do not run the seed script against production. If initial staff accounts are required, seed a clean non-production database using a one-time secret, transfer only required account records through an approved process, and rotate credentials immediately.
5. Enable scheduled encrypted backups, test restoring to a separate database, monitor API/database health, and document the host-specific rollback procedure.
