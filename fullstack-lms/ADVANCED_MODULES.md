# Advanced LMS Expansion — Implementation Report

Scope: the isolated `fullstack-lms/` system only. The original FastAPI application, root files, and pre-existing work were not modified.

Status legend:

- **Implemented in code**: database migration, server routes/services, and a frontend page exist.
- **Unit-tested**: pure policy/validation helpers run under `node:test`.
- **Live DB workflow not run here**: no MySQL server was configured in this workspace, so migrations were not applied and HTTP flows were not executed end to end against real data.

Run the expansion with:

```bash
cd fullstack-lms/backend
npm ci
npm run migrate
npm run seed
npm test
npm run dev

cd ../frontend
npm ci
npm run build
npm run dev
```

---

## Prioritization

Priority reflects value versus complexity, and matches the `Advanced modules` directory page.

| Priority | Modules | Reason |
| --- | --- | --- |
| P0 | Self-service kiosk, inventory audit, acquisitions, equipment lending, events, helpdesk, renewal/fine appeals, privacy governance | High operational/legal value, mostly transactional CRUD with bounded integrations; reuse existing circulation and audit infrastructure. |
| P1 | Course reading lists, research workspace, inter-library sharing, digital resources, accessibility, occupancy, donations | Higher domain complexity, policy/metadata constraints, or optional external integrations. |

---

## 1. Course-based reading lists

**Implemented in code.** Extends the existing `reading_lists` feature instead of duplicating it.

- Added `academic_programs`, `courses`, `course_enrollments`, `course_reading_assignments`, `reading_progress`.
- Extended `reading_lists` with `program_id`, `course_id`, `semester`, `chapter`, and `list_kind` (`required`/`recommended`).
- Faculty/staff can create programs, courses, enrollments, and required/recommended reading assignments.
- Members see books relevant to their enrolled courses via `GET /courses/me/books`.
- Availability and explicit completion status are summarized by `summarizeReadingProgress`; unknown progress is never assumed complete.

**API:** `GET/POST /courses`, `GET /courses/programs`, `POST /courses/programs`, `GET /courses/me/books`, `POST /courses/:id/enroll`, `POST /courses/:id/reading-list`, `GET /courses/:id`, `GET /courses/:id/progress`, `PATCH /courses/progress/:bookId`.

**Page:** `/courses`.

**Tested:** progress summary is empty without assignments, counts only explicit statuses plus availability, and rounds percentages without inventing progress.

**Dependencies/limitations:** Enrollment records must be supplied from the institution's SIS or created manually; no SIS integration is configured. Catalog sources copied into citations omit unverified year/page values.

---

## 2. Academic research workspace

**Implemented in code.**

- Added `research_projects`, `research_sources`, `research_notes`, `research_bookmarks`.
- Users save references, organize sources, write notes, and bookmark materials.
- Source records are either catalog-derived (`title`, `author`, `publisher` only) or user-entered with `metadata_verified = false` until explicit field verification.
- APA, MLA, and IEEE citations are generated from `src/utils/citations.js`.

**API:** `GET/POST /research/projects`, `GET/POST /research/sources`, `PATCH /research/sources/:sourceId/verify`, `GET/POST /research/notes`, `GET/POST /research/bookmarks`, `GET /research/citations/:sourceId?style=apa|mla|ieee`, `POST /research/citations/export`.

**Page:** `/research`.

**Tested:** verified APA metadata is used verbatim; missing year returns `incomplete_metadata` instead of `n.d.`; unverified user fields are refused; missing pages are never fabricated; verified DOI/URL/pages are appended only when explicitly verified; unsupported styles are rejected.

**Dependencies/limitations:** No external citation database or DOI resolver is configured. Verified metadata must come from the catalog or explicit user verification.

---

## 3. Inter-library resource sharing

**Implemented in code.**

- Added `institutions`, `library_branches`, `consortium_memberships`, `lending_policies`, `resource_sharing_requests`, `resource_transfers`.
- Tracks ownership branch, borrowing branch, lending period, transfer, and return.
- `evaluateSharingPolicy` enforces active membership, explicit permission, item limits, transfer permission, and loan-period caps.

**API:** `GET/POST /interlibrary/institutions`, `GET/POST /interlibrary/branches`, `GET/POST /interlibrary/memberships`, `GET/POST /interlibrary/policies`, `GET/POST /interlibrary/requests`, `POST /interlibrary/requests/:id/decide`, `POST /interlibrary/requests/:id/transfer`, `POST /interlibrary/requests/:id/return`.

**Page:** `/interlibrary`.

**Tested:** allowed request capped by policy; over-cap period denied; disabled/missing policies deny; institution without active membership denied; expired membership denied; same-institution and invalid requests denied; item limits and transfer permissions enforced.

**Dependencies/limitations:** Consortium agreements, institution/branch master data, and contact assignments must be provisioned by staff. No external ILL protocol (for example, ISO ILL) is implemented.

---

## 4. Self-service borrowing kiosk

**Implemented in code.** Hardware is optional.

- Added `kiosk_terminals`, `kiosk_sessions`, `kiosk_transactions`, `kiosk_errors`.
- QR payloads (`SW:MEMBER:`, `SW:BOOK:`) and optional RFID strings are accepted; no hardware SDK is required.
- `POST /kiosk/issue` delegates to the existing `issueLoan`; `POST /kiosk/return` delegates to `returnLoan`. Eligibility is rechecked server-side; client flags are ignored.
- Transactions and failures are recorded with terminal/session context.

**API:** `GET /kiosk/terminals`, `POST /kiosk/sessions`, `POST /kiosk/sessions/:id/close`, `POST /kiosk/issue`, `POST /kiosk/return`, `GET /kiosk/transactions`, `GET /kiosk/errors`.

**Page:** `/kiosk` (staff).

**Tested:** active member/available copy allowed; inactive member rejected; unavailable copy rejected for issue but allowed for return; blocked member/copy rejected; client eligibility flags and expired membership ignored.

**Dependencies/limitations:** Physical RFID readers and kiosk hardware must be supplied separately. Kiosk error logs are observational and do not bypass circulation errors.

---

## 5. Smart inventory audit

**Implemented in code.**

- Added `inventory_audits`, `inventory_scan_lines`, `inventory_findings`.
- Mobile-friendly scan entry accepts batch arrays capped at 500 lines.
- `analyzeScanLines` detects missing, misplaced, duplicate, wrong-category, and unknown-barcode findings.
- Staff can verify findings and download a CSV report.

**API:** `GET/POST /inventory-audits`, `GET /inventory-audits/:id`, `POST /inventory-audits/:id/scans`, `POST /inventory-audits/:id/analyze`, `GET /inventory-audits/:id/findings`, `POST /inventory-audits/findings/:id/verify`, `GET /inventory-audits/:id/report.csv`. A singular `/inventory-audit` alias is also mounted.

**Page:** `/inventory-audit` (staff).

**Tested:** missing catalogued copy, wrong shelf, duplicate barcode, wrong category, unknown barcode, and capped batch behavior.

**Dependencies/limitations:** Scanners/phones provide barcodes; expected stock excludes issued/lost copies by design. Shelf/category master data must be maintained in the catalogue.

---

## 6. Digital resource library

**Implemented in code for metadata, licensing, and viewer sessions.**

- Added `digital_resources`, `digital_licenses`, `digital_access_grants`, `digital_viewer_sessions`.
- `evaluateDigitalAccess` checks expiry, membership tier, active grants, archived/status state, license activity, and concurrent-access limits.
- Viewer sessions return a short-lived token; only its SHA-256 hash is stored. No raw file path is exposed.

**API:** `GET/POST /digital-resources`, `GET /digital-resources/:id`, `GET /digital-resources/:id/viewer`, `POST /digital-resources/:id/license`, `POST /digital-resources/:id/access`, `POST /digital-resources/sessions/:id/close`.

**Page:** `/digital-resources`.

**Tested:** allowed below limit; expired license denied; wrong tier denied; concurrent limit denied; revoked grants, inactive licenses, and archived resources denied.

**Dependencies/limitations:** **No binary document storage or DRM is implemented.** Actual content delivery requires a licensed external store/viewer. License terms and `VIEWER_SESSION_TTL_MINUTES` (default 10, clamped 1–60) must be configured.

---

## 7. Book acquisition workflow

**Implemented in code.**

- Added `suppliers`, `acquisition_budgets`, `acquisition_requests`, `purchase_orders`, `purchase_order_items`, `receiving_records`.
- Suggestions, librarian review/approval, supplier/budget tracking, purchase orders, receiving, budget commit/spend movement, and CSV/JSON reports.
- Approved intake creates catalog records inside a transaction. Only supplied title/author/ISBN are used; missing metadata is left null.

**API:** `GET/POST /acquisitions/suggestions`, `GET /acquisitions/requests`, `POST /acquisitions/requests/:id/review`, `POST /acquisitions/requests/:id/approve`, `GET/POST /acquisitions/suppliers`, `GET/POST /acquisitions/budgets`, `GET/POST /acquisitions/purchase-orders`, `GET /acquisitions/purchase-orders/:id/items`, `GET/POST /acquisitions/receiving`, `GET /acquisitions/report`, `GET /acquisitions/report.csv`.

**Page:** `/acquisitions`.

**Tested:** cost above remaining budget rejected; duplicate ISBN rejected regardless of formatting; eligible request approved and cost reserved; required-budget policy enforced; row summaries.

**Dependencies/limitations:** Supplier and budget master data must be entered by staff. Generated catalog barcodes use `ACQ-<receivingId>-<index>` when none are supplied.

---

## 8. Educational equipment lending

**Implemented in code.**

- Added `equipment_categories`, `equipment_assets`, `equipment_loans`.
- Tracks individual assets, condition, availability, and borrowing history.
- Due dates, due-soon state, and grace-period overdue rules are policy-driven via settings.

**API:** `GET/POST /equipment/categories`, `GET/POST /equipment/assets`, `GET /equipment/assets/:id/history`, `POST /equipment/assets/:id/issue`, `GET /equipment/loans`, `POST /equipment/loans/:id/return`, `GET /equipment/overdue`.

**Page:** `/equipment`.

**Tested:** on-time, due-soon within 24 hours, grace-period handling, overdue after grace, closed loans, and loan decoration with `due_state`.

**Dependencies/limitations:** Issue/return are staff-only. Physical asset labeling is manual; no hardware integration is required.

---

## 9. Events and workshops

**Implemented in code.**

- Added `events`, `event_registrations`, `event_announcements`.
- Supports registration, attendance, capacity limits, waitlist/full state, announcements, JSON participation summaries, and CSV reports.

**API:** `GET/POST /events`, `GET /events/:id`, `POST /events/:id/register`, `POST /events/:id/attendance`, `GET/POST /events/:id/announcements`, `GET /events/:id/report`, `GET /events/:id/report.csv`.

**Page:** `/events`.

**Tested:** open while places remain; full without waitlist; waitlist when enabled; cancelled precedence; capacity `0` treated as unlimited; registration status counts.

**Dependencies/limitations:** Existing `notices` remain the announcement board; this module is for event registration/attendance. Staff configure capacity and waitlist settings.

---

## 10. Digital librarian helpdesk

**Implemented in code.**

- Added `helpdesk_tickets`, `helpdesk_comments`, `helpdesk_assignments`.
- Categories, priorities, assignments, comments, resolution status, first-response/resolved/closed timestamps, and ticket history.
- `nextTicketStatus` enforces `open → assigned → resolved → closed`; members can confirm resolution but cannot resolve or assign.

**API:** `GET /helpdesk/categories`, `GET/POST /helpdesk/tickets`, `GET /helpdesk/tickets/:id`, `POST /helpdesk/tickets/:id/comments`, `POST /helpdesk/tickets/:id/assign`, `PATCH /helpdesk/tickets/:id/status`.

**Page:** `/helpdesk`.

**Tested:** valid transition chain; member confirmation; member resolve blocked; invalid transitions and unknown actions rejected; reopen returns to assigned.

**Dependencies/limitations:** Assignment takes an active staff user ID; a staff picker endpoint would improve the UI. No email/SMS notification transport is configured.

---

## 11. Renewal and fine appeals

**Implemented in code.** Separate from the existing fine-forgiveness credits.

- Added `renewal_requests`, `fine_appeals` and policy settings.
- `evaluateRenewalEligibility` enforces active loan, max renewals, reservation block, and overdue limit.
- `evaluateFineAppeal` enforces unpaid/inactive/duplicate/limit rules, calculation tolerance, first-time capped allowance, and repeat-dispute restrictions.
- Staff decisions record explanation and policy outcome. Approved renewals call the existing `renewLoan`.

**API:** `GET /appeals/policy`, `GET/POST /appeals/renewals`, `GET/POST /appeals/fines`, `POST /appeals/renewals/:id/decide`, `POST /appeals/fines/:id/decide`.

**Page:** `/appeals`.

**Tested:** waiting reservation blocks renewal; max renewals enforced; overdue limit enforced; eligible renewal computes next date; first-time dispute capped; duplicate/over-limit disputes blocked; calculation-error adjustment; staff-only decisions.

**Dependencies/limitations:** If post-decision `renewLoan` execution fails, the request remains approved with `execution_notes` and a pending-execution audit entry; no automatic retry was added. Fine adjustments are capped and recorded; rejected/upheld decisions never change the fine.

---

## 12. Accessible reading environment

**Implemented in code.**

- Added `accessibility_preferences` and `accessible_formats`; separate from theme/language `user_preferences`.
- Font scale, contrast, reading mode, TTS toggle/rate, and keyboard shortcuts are persisted server-side.
- The page previews settings locally and uses browser `SpeechSynthesis` when available.
- `sanitizeAccessibilityPreferences` clamps font `100–200%` and TTS rate `0.5–2.0`, and rejects invalid modes.

**API:** `GET/PUT /accessibility/preferences`, `GET/POST /accessibility/formats`.

**Page:** `/accessibility`.

**Tested:** clamping, invalid contrast/reading modes rejected, boolean flags normalized, non-numeric font size rejected.

**Dependencies/limitations:** TTS is feature-detected and optional; no third-party TTS service is configured. Accessible format records are metadata/legal-basis records, not file delivery. Global CSS changes are not forced by this page.

---

## 13. Occupancy intelligence

**Implemented in code.**

- Added `occupancy_snapshots` and `occupancy_sensor_readings`.
- Check-ins derive from existing `study_bookings`; sensors are optional and staff-only.
- `occupancySummary` returns only aggregate fields: capacity, occupied, available, rate, check-in count, sensor count, `source`, and `estimate`.
- Public responses contain no member names, member IDs, booking IDs, or sensor references.

**API:** `GET /occupancy`, `GET /occupancy/report.csv`, `GET /occupancy/:roomId`, `POST /occupancy/check-in`, `POST /occupancy/sensors`, `POST /occupancy/snapshots`.

**Page:** `/occupancy`.

**Tested:** exact privacy-safe key set; latest sensor reading wins; `estimate` flag; counts clamped to capacity; empty input handled.

**Dependencies/limitations:** Sensor hardware is optional. Check-in availability is explicitly labeled estimated; no personal tracking is exposed in aggregate endpoints.

---

## 14. Donation and book exchange

**Implemented in code.** Extends the existing community listing/catalog instead of duplicating it.

- Added `donation_offers`, `donation_inspections`, `exchange_transactions`, `donated_inventory`.
- Member offers, staff inspection/approval, repair/reject decisions, exchange transactions, and separate donated inventory tagging.
- `donationDecision` returns accepted/rejected/needs_repair and tags `separate_inventory`, including exchange-source tagging.

**API:** `GET/POST /donations/offers`, `GET /donations/inspections`, `POST /donations/offers/:id/inspect`, `POST /donations/offers/:id/decide`, `POST /donations/offers/:id/add-inventory`, `POST /donations/exchange`, `GET /donations/inventory`.

**Page:** `/donations`.

**Tested:** accepted into separate inventory; damaged rejected by policy; needs-repair and missing inspection; accept-without-inspection policy; exchange tagged separately.

**Dependencies/limitations:** No waiver credits are awarded here; credits remain in the existing community module. Conversion to catalog stock is staff-controlled.

---

## 15. Privacy and data governance

**Implemented in code.**

- Added `reading_history_visibility`, `data_retention_policies`, `data_deletion_requests`, `sensitive_access_logs`.
- Members choose reading-history visibility. Staff/admin manage retention policies and deletion requests.
- `evaluateRetention` decides keep/anonymize/delete boundaries but never purges data.
- Staff reads of another member's loans, fines, reviews, and borrowing history now write `sensitive_access_logs` plus `audit_logs` through `src/utils/sensitive-access.js`.

**API:** `GET/PUT /privacy/visibility`, `GET/POST /privacy/policies`, `GET/POST /privacy/deletion-requests`, `POST /privacy/deletion-requests/:id/decide`, `POST /privacy/sensitive-access`, `GET /privacy/sensitive-access`.

**Page:** `/privacy`.

**Tested:** keep inside window; delete/anonymize at boundary and beyond; zero-day policy; invalid dates; visibility-level access decisions.

**Dependencies/limitations:** **Automatic retention enforcement is not implemented**; approval records intent and `enforcement: 'scheduled-job-required'`. A scheduled job must be added. Deletion completion is not a hard erase and must be designed against legal hold requirements.

---

## Verification performed

| Check | Result |
| --- | --- |
| `npm test` in `fullstack-lms/backend` | 88 tests pass, 0 fail |
| `node --check` on all backend JS files | Pass |
| Backend app import with test `JWT_SECRET` | Pass; Express app default export resolves |
| `npm run build` in `fullstack-lms/frontend` | Pass; 1653 modules transformed |
| Live MySQL migration/API workflow | **Not run** — no MySQL server configured in this workspace |
| Hardware/RFID/sensors/external document store | **Not tested** — no hardware or third-party service configured |

Automated tests cover pure policy helpers, validation/clamping, citation metadata integrity, role boundaries, policy evaluation, and state transitions. They do not require MySQL.

---

## Third-party services, licenses, and infrastructure dependencies

| Dependency | Status / purpose |
| --- | --- |
| MySQL 8.0 | Required for all persistent data, transactions, triggers, and migration ledger. Must be provisioned externally. |
| Node.js 18+ / Express | Required runtime and REST framework. |
| React + Vite + Tailwind CSS v4 | Frontend build/runtime; no new UI framework dependencies were added. |
| `lucide-react` | Existing icon library. |
| `qrcode.react` / `BarcodeDetector` | Existing QR generation; browser BarcodeDetector is optional/manual entry fallback exists. |
| Browser `SpeechSynthesis` | Optional text-to-speech; feature-detected. No third-party TTS license required unless a hosted voice is added later. |
| RFID readers / occupancy sensors | Optional hardware only. API accepts plain tokens/counts. |
| Licensed external document store/viewer | Required for real digital-resource content delivery. Not bundled; no DRM is implemented. |
| SIS / consortium / supplier systems | Not integrated. Programs, enrollments, institutions, memberships, suppliers, and budgets are managed manually through the API. |
| Scheduler | Required for retention/deletion enforcement and existing fine accrual. Not configured here. |

---

## Explicitly not implemented

- No live database migration or end-to-end HTTP workflow was executed in this workspace.
- No automatic retention/deletion purge job.
- No binary document storage, DRM, or licensed content delivery.
- No SIS, ILL, supplier, email/SMS, or hardware device integration.
- No external bibliographic metadata resolver; citations never guess missing fields.
- No commits or pushes were made.
