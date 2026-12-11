# AgriBook 2.0 Architecture

AgriBook 2.0 is a bilingual (Marathi and English) multi-tenant farm accounting platform built for Indian farmers managing sole-proprietor orchards, partnered seasonal crops, and daily wage labour. Four role-scoped portals (**Farmer / Owner**, **Partner**, **Worker**, and **Super Admin**) share a single REST API and offline-capable Progressive Web App.

See [docs/architecture.md](docs/architecture.md) for Mermaid system, offline-sync, and ledger sequence diagrams.

---

## 1. Technology Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| **Runtime** | Node.js 22 (`>= 22.13.0`) | Strict ESM TypeScript (`"type": "module"`) |
| **API Server** | Express 4 + TypeScript (strict) | Thin route handlers under `/api/v1`, Zod request validation, central error handler |
| **Primary Database** | MongoDB Atlas (Mongoose 8) | Multi-document ACID transactions via replica set; compound farm-scoped indexes |
| **Test Database** | `mongodb-memory-server` (ReplSet) | Isolated per-run in-memory replica set for Vitest + Supertest |
| **Client UI** | React 18 + Vite 5 | TypeScript + `.jsx` shell, Tailwind CSS 3.4, React Router 6, TanStack Query 5, Zustand |
| **Offline Storage** | IndexedDB (`idb` + Dexie 3) + Service Worker | Offline mutation outbox, last-known query persistence, conflict queue, VitePWA Workbox |
| **Charts & PDF** | Recharts (lazy-loaded) & PDFKit + QRCode | Runtime-cached chart bundle; PDF reports with embedded verification QR codes |
| **Auth & Security** | JWT + Refresh Rotation, `@simplewebauthn`, `web-push`, `helmet` | 30-day sessions, hardware biometric unlock, CSP, HSTS, timed lockouts, rate limits |
| **Testing & QA** | Vitest + V8 coverage, `fast-check`, Playwright, `@axe-core/playwright`, k6 | Property-based invariants, 5-flow E2E, WCAG AA checks, p95 load testing |

---

## 2. Core Accounting & Domain Architecture

### Crop Cycle Accounting Unit
- Every expense, sale, payment receipt, attendance mark, and spray log belongs to a single `CropCycle` and carries `farm_id` (enforced centrally through `getScope()`).
- **Orchard Mode** (e.g., Mango, Pomegranate) tracks multi-year crop years (`crop_year`) with cumulative ROI across seasons.
- **Batch Mode** (e.g., Tomato, Cucumber) tracks planting-to-settlement profitability for a single harvest cycle.
- **Integer Paise Precision**: All monetary amounts are stored strictly as integer `*_paise` fields, never floats, and formatted only at UI or PDF/print boundaries (`रु.` in Marathi, `Rs` in English, Indian numbering).

### Partnership Split & Immutable Ledger
- Each `Expense` stores both **who paid** (`paid_by_user_id`) and **who bears it** (`farmer_share_paise`, `partner_share_paise`) resolved from effective-dated `SplitRule` records (`partnership_id + category_id + rule_version`) at write time so historical entries never shift if rules change.
- **Reversals Over Deletes**: Posted expenses, sales, advances, and worker payments cannot be silently deleted; reversals emit equal-and-opposite `reversal_of` records and counter-entries.
- **Hash-Chained Partner Ledger**: Every `PartnerLedger` entry computes `record_hash = SHA-256(canonical_json + prev_hash)` chained from `LEDGER_HASH_GENESIS`. Statements embed the head hash as a scannable QR code verified at `/verify/:hash`.
- **Two-Party Settlement Attestation**: Settlements move through `pending -> attested | disputed`, storing timestamps, actor IDs, and WebAuthn/session attestation methods.
- **Period Locks & Approval Thresholds**: Owners can lock closed months (`409 PERIOD_LOCKED`), close crop years with carried-forward opening balances, and enforce dual confirmation above high-value expense thresholds.

### Partner Change Requests & Worker Ledger
- Partner writes create `ChangeRequest` rows requiring owner approval before touching financial ledgers.
- Worker attendance saved by the owner is immediately approved (`status: 'approved'`), atomically posting the corresponding Labour expense (following partnership split rules) and worker ledger credit in a single MongoDB transaction.
- Worker balances follow `earned - paid = balance` using dated `WorkerRate` schedules, with advances tracked against payouts.

### Pre-Harvest Interval (PHI) Compliance
- Spray logs (`SprayLog`) calculate `safe_harvest_date` from the chemical's PHI window.
- Active PHI windows block `POST /api/v1/cycles/:id/harvest` with HTTP `409 SPRAY_PHI_BLOCKED`, while allowing sales of already-harvested produce with a `phi_warning` surfaced in the UI.

---

## 3. Offline-First PWA & Sync Architecture

1. **Client Reads**: TanStack Query persists read caches locally (`localStorage` persister) so screens render last-known farm balances and cycles offline with an explicit offline indicator.
2. **Offline Writes**: When offline or on network failure, idempotent mutations (`client_uuid`) queue in IndexedDB (`idb`) along with queued photo attachments resized to `1200px` max dimension.
3. **Sync & Conflict Resolution**: On reconnect, `offlineSync` replays queued mutations sequentially against Express. Optimistic-concurrency conflicts (`updated_at` / version mismatches) preserve both versions for manual resolution on `/sync` and record the loser in `AuditLog`.
4. **Workbox Runtime Caching**: `vite-plugin-pwa` precaches the app shell while excluding the heavy `LazyChart` bundle (~371 KB), caching charts on demand with `CacheFirst`.

---

## 4. Production Deployment & Operations

- **Client**: Deployed on Vercel (`vercel.json`) with `/api/*` rewritten to the API origin so browser requests stay same-origin without CORS overhead.
- **Server**: Deployed on Render (`render.yaml`, Node 22) with health readiness at `GET /api/v1/health/ready`, daily rotating JSON logs via `pino` (30-day retention), and an owner Operations & Health view (`/operations`) reporting database latency, all 7 scheduled jobs (`SUPPORTED_JOBS`), and recent warnings/errors.
- **Database**: MongoDB Atlas M0/dedicated replica set using compound indexes tailored to dashboard aggregations, ledger integrity walks, and 90-day mandi price retention + monthly rollups.
