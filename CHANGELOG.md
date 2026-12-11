# Changelog

All notable releases and engineering milestones of **AgriBook 2.0** (formerly KrishiOS).

## [2.0.0] - 2026-12-11 (Parts 1–7)

### Part 7 — Verification, Documentation, Accessibility & Research Instrumentation
- Added `fast-check` property-based ledger tests verifying balance and hash-chain invariants across random sequences of expenses, sales, payments, and reversals.
- Wired `@vitest/coverage-v8` into `npm test` (`vitest run --coverage`).
- Added Playwright 5-flow E2E suite (PIN login, expense, sale, attendance, settlement with WebAuthn attestation), `@axe-core/playwright` accessibility checks, and k6 p95 load tests.
- Added GitHub Actions CI workflow (`.github/workflows/ci.yml`) and `husky` pre-commit hook enforcing `typecheck` and `lint`.
- Rewrote `FARM_ARCHITECTURE.md`, `README.md`, added Mermaid diagrams (`docs/architecture.md`), added schema-driven API generator (`scripts/generate-api-docs.ts`), and removed legacy dead `.jsx`/`.js` files and stray shortcut binary.
- Unified Marathi/Latin numeral & currency formatting, added `aria-label` fixes across icon-only controls, implemented focus trapping & focus restoration (`useFocusTrap`) on modals/sheets/drawers, brought colour tokens to WCAG AA (`>= 4.5:1`), and honoured `prefers-reduced-motion`.
- Added anonymous entry time-to-record telemetry, anonymised owner research export (`GET /api/v1/farms/current/research-export`), post-20-entry SUS usability survey, and paper reconciliation baseline timer.

### Part 6 — Performance & Operations
- Audited dashboard, ledger, market, and report queries and added compound/sparse Mongoose indexes across 9 collections.
- Consolidated dashboard aggregations with `$facet` pipelines and eliminated N+1 queries in `getCycleLedgers` and `getYourCropsToday`.
- Added strict pagination caps (`max 200`), 30-minute reference data cache headers, 200+ row table virtualization, `1200px` client photo compression, `LazyChart` precache exclusion, and sidebar hover route prefetching.
- Added owner user management, farm profile `area_unit` editing, per-channel/event notification preferences, audited personal data erasure (`POST /api/v1/auth/users/:id/erase`), `/operations` health & 7-job status page, and 30-day daily rotating application logs.

### Part 5 — Offline Sync, Mobile Interaction & Presentation
- Documented conflict resolution policy with loser audit logging, per-record sync badges, `/sync` issue resolver, >50 outbox warnings, and offline photo upload replay.
- Added quick-add sheet, swipeable row actions, pull-to-refresh, thumb amount keypad, undo delete toast, dark mode tokens, 120% large-text mode, and landscape/tablet layouts.

### Part 4 — Bank Reports, Exports & QR Statement Verification
- Added Bank Income Statement PDF, Insurance Claim Report PDF, multi-year Season Comparison, Bulk Cycle PDF export, `.xlsx` workbook export, audit trail in farm `.zip` export, QR hash verification (`/verify/:hash`), and monthly summary notification jobs.

### Part 3 — Security, WebAuthn Attestation & CSP/HSTS
- Enforced invite-code partner onboarding, WebAuthn settlement attestation, weak PIN blocklists, timed lockouts, active session management, impersonation expiry + reason logging, farm audit log + CSV export, permission matrix, CSP, and HSTS headers.

### Part 2 — Financial Controls & Accounting Rules
- Added period locking (`409 PERIOD_LOCKED`), reversal workflows replacing edits, split-rule versioning, high-value expense approval thresholds, negative balance clarity, settlement receipt PDFs, partial settlements, separate advance tracking, duplicate warnings, CSV bulk import, opening balances, year-end closings, area-based cost allocation, and dated worker rate histories.

### Part 1 — Mobile Shell, PHI Rules, Branding & WebAuthn / Web Push
- Rebranded product from KrishiOS to **AgriBook 2.0**, integrated brand logo across PWA icons, sidebar, login, and PDF/print headers.
- Enforced PHI blocking on harvests only (`409 SPRAY_PHI_BLOCKED`) while allowing sales with warnings; made owner-saved attendance auto-approve atomically.
- Added public Marathi/English landing page with self-hosted fonts, 3-day mandi strip + live refresh budget, popup-safe print flow, 30-day session refresh, WebAuthn biometric login, Web Push reminders, and operations runbooks (`docs/deploy.md`, `docs/runbook.md`).

## [1.0.0] - Initial Release (KrishiOS)
- Initial multi-tenant farm accounting MVP with crop cycles, partnership splits, worker ledger, mandi price sync, and basic PWA shell.
