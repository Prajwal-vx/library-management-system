# Smart Library feature report

The smart-library extension is implemented in the existing FastAPI/SQLAlchemy application. Its new API routes are documented in the generated OpenAPI page at `/docs` after starting the app. Database changes are in Alembic revisions `0004` through `0009`.

All signed-in roles can manage their own name, email, and optional phone number at `/account`. Password changes verify the current password, apply the existing password policy, record an audit event, and revoke the current session.

| Module | Current implementation | Remaining work / dependency |
|---|---|---|
| AI Smart Librarian | `/smart-librarian` and `POST /api/assistant` answer from approved FAQ text and live catalog results. Returned titles, availability, and locations are queried from the database. Members can include saved interests and filter by reading level. Search works without a provider. | Optional OpenAI-compatible API key, base URL, and model enable query extraction only. The answer itself is deliberately retrieval-based; a generative answer layer with citation validation is not enabled. |
| Intelligent discovery | `/api/discovery/search`, category filtering, fuzzy typo matching, topic synonyms, description/publisher search, relevance scores, separate copy availability, related-title endpoint, and reading-interest recommendations. | Search is catalog-scale SQL/Python ranking, not a dedicated search engine. No separate keyword-index field or relevance benchmark has been added. |
| QR shelf navigation | Staff-only `GET /api/copies/{id}/qr.svg` creates a per-copy QR code. Scanning links to `/c/{id}`, which shows catalog, copy, and shelf details. Issue/return still require staff routes. | Set `PUBLIC_BASE_URL` to the deployed HTTPS origin before printing labels. Verify printed labels with the institution's scanners before bulk use. |
| Personal reading passport | Private profile, interests, goal, completed-book notes, borrowing history, saved titles, computed progress/achievements, and opt-in display name sharing on approved reviews. | Social sharing covers review display only; there are no public profile pages or arbitrary book lists. |
| Study booking | Staff can create seats/rooms; members can view schedules, book, cancel, and check in. Enforces two daily bookings, four-hour maximum, 30-day horizon, 15-minute check-in window, and overlap checks. Expired bookings are closed when booking/calendar APIs run. SQLite migration adds overlap triggers. | No calendar UI or scheduled expiry worker. PostgreSQL needs an exclusion constraint/transaction strategy configured for its deployment before relying on concurrent booking writes. |
| Book community | Public/private groups, membership checks, moderated posts/comments, reports, approved reviews, member reporting, and staff moderation/audit actions are available through the Smart Tools page and APIs. | Book reviews can be submitted through the API; user-to-user recommendations and review submission controls in the page are not implemented. |
| Predictive analytics | Staff APIs return historical popularity, category demand, overdue rate, open-request procurement priority, and CSV export. Responses label estimates and state the historical window. | This is transparent historical analysis, not a statistical demand forecast. Charts and date/category filters are not yet in the interface. |
| Accessibility | The interface is English-only. Browser speech recognition can populate catalog search in English when supported; keyboard and screen-reader labels are present. | Nepali translation and text-size controls have been removed. Voice search depends on browser support; an assistive-technology/contrast audit remains. |
| Student book requests | Members can create and support open requests. Staff can move requests through reviewing/approved/declined/ordered; the dashboard data ranks open requests by supporters. | Procurement decisions and acquisition are manual; no purchasing-system integration is included. |
| PWA | Install manifest, root-scoped service worker, essential static cache, offline catalog page, and cached catalog search results. Offline results warn that availability may be stale. | Requires HTTPS (localhost is supported by browsers as a secure context). No offline circulation writes are queued or synchronized, so no stale client can overwrite a loan or return. |
| Notification center | In-app notifications, read state, per-type preferences, stored delivery status, request/booking updates, announcements, and existing due/overdue generation. | Notifications are in-app only. Due reminders require the existing administrator trigger; no scheduler, email, SMS, or push provider is configured. |
| Book condition | Staff can record available, damaged, missing, and under-repair inspections per physical copy. Inspection history and existing loss/damage records are retained. | No repair work-order assignment or repair-completion workflow is included. |

## External configuration

- AI query extraction is optional. Configure `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL`; keep them in the backend environment. Without these values, catalog and FAQ fallback remains available.
- Set `PUBLIC_BASE_URL` to the public HTTPS application origin before generating QR labels outside local development.
- PWA installation and offline service workers require HTTPS except on browser-recognized local development origins.
- Browser voice search requires a supported browser and may use browser-vendor speech services; no audio is sent to this server.
- Email, SMS, and push notifications require a provider and are not currently configured.

## Verification

`python -m pytest -q` covers catalog typo matching, QR SVG generation/uniqueness, reading profile privacy, study booking conflicts, book request support, review moderation, inspection history, AI fallback grounding, notification preferences, and estimate labeling, alongside the core circulation/security service tests. These tests do not replace production concurrency testing, camera/scanner testing, a visual accessibility audit, or provider integration testing.
