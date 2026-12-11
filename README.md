# AgriBook 2.0

**AgriBook** (formerly KrishiOS) is a bilingual (Marathi and English) multi-tenant farm accounting and operations platform built for Indian farmers managing sole-proprietor orchards, partnered seasonal crops, and daily wage labour. Four role-scoped portals (**Farmer / Owner**, **Partner**, **Worker**, and **Super Admin**) share a single Express REST API and offline-capable Progressive Web App.

## Key Capabilities & Views

- **Public Marathi Landing Page (`/`) & Biometric PIN Auth (`/login`)**: Self-hosted Devanagari & Latin fonts (`Inter` + `Noto Sans Devanagari`), inline ledger preview card, WebAuthn fingerprint/screen-lock login, and 30-day session persistence.
- **Owner Dashboard (`/`)**: Live balance summary ("What do I owe / owed"), current crop profit & cost/kg, attention alerts (pending partner approvals, active spray PHI windows, mandi sync status), compact weather bar, category donut & monthly spend charts, and one-tap quick actions.
- **Crop Cycles & Hash-Chained Ledger (`/crops`, `/cycles/:id`)**: Both seasonal batch cycles and multi-year orchard modes, effective-dated split rules, immutable reversal workflows, period locks, high-value approval thresholds, two-party attested settlements, and QR-verified statement PDFs (`/verify/:hash`).
- **Mobile-First Operations (`/attendance`, `/workers`, `/partners`, `/market`, `/weather`, `/operations`, `/research`)**: Instant auto-approved owner attendance grid, 3-day APMC mandi trends with live refresh budget, offline IndexedDB mutation outbox + conflict resolver (`/sync`), 30-day rotating server logs, and built-in usability/timing baseline instrumentation.

## Brand & Visual Assets

- Application icons & brand mark (`192x192`, `512x512` any/maskable, `180x180` apple-touch-icon, multi-size favicons): [`client/public/icons/`](client/public/icons/) and [`client/public/brand/`](client/public/brand/) (see [`docs/brand.md`](docs/brand.md)).
- System, offline-sync, and accounting Mermaid architecture diagrams: [`docs/architecture.md`](docs/architecture.md) and [`FARM_ARCHITECTURE.md`](FARM_ARCHITECTURE.md).

---

## Prerequisites

- **Node.js** `>= 22.13.0` (`npm >= 10`)
- **MongoDB Atlas** cluster (or a local MongoDB replica set for multi-document Mongoose transactions)

## Environment Variables

Copy `server/.env.example` to `server/.env`:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production` |
| `PORT` | Yes | `3000` | Express listen port |
| `MONGODB_URI` | Yes | — | MongoDB Atlas / replica set connection string |
| `JWT_SECRET` | Yes | — | 64-char hex signing secret |
| `JWT_REFRESH_SECRET` | Yes | — | Separate 64-char hex refresh secret |
| `CLIENT_ORIGIN` | Yes | `http://localhost:5173` | Allowed CORS frontend origins |
| `WEBAUTHN_RP_ID` | Yes (prod) | `localhost` | Exact deployed hostname for WebAuthn credentials |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Optional | `""` | Web Push VAPID keys (paired with `VITE_VAPID_PUBLIC_KEY`) |
| `APMC_API_KEY` | Optional | `""` | data.gov.in Agmarknet API key |
| `WEATHER_API_KEY` | Optional | `""` | OpenWeatherMap key (NASA POWER / Open-Meteo fallback built in) |
| `ALLOW_DEMO_SEED` | Dev only | `""` | Must be empty/`false` in production |

Full environment reference & production secrets checklist: [`docs/deploy.md`](docs/deploy.md).

---

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   npm run setup
   ```
2. **Configure environment**:
   ```bash
   cp server/.env.example server/.env
   ```
3. **Seed master data and optional demo farm** (`Shivneri Farms`):
   ```bash
   npm run seed
   npm run seed:demo
   ```
4. **Start API + Vite client**:
   ```bash
   npm run dev
   ```
   - Web client: `http://localhost:5173`
   - API health: `http://localhost:3000/api/v1/health`

### Demo Credentials (`Shivneri Farms`)

| Role | Phone | PIN | Notes |
| --- | --- | --- | --- |
| **Farmer (Owner)** | `9800000001` | `1234` | Full farm dashboard, approvals, exports, operations |
| **Partner (Ramesh)** | `9800000002` | `1234` | Tomato cycle ledger & biometric settlement attestation |
| **Worker (Ganesh)** | `9800000011` | `1234` | Mobile Marathi Worker portal (`/worker`) |

---

## Testing & Verification

| Check | Command | Scope / Current Result |
| --- | --- | --- |
| **Typecheck** | `npm run typecheck` | Strict `tsc --noEmit` across `server` and `client` |
| **Lint + i18n** | `npm run lint` | ESLint (`server` & `client`) + EN/MR dictionary parity check (`1862` matched keys) |
| **Unit, Integration & Property Tests** | `npm test` | **87 passed** across **24 Vitest files** (with V8 coverage against `mongodb-memory-server` ReplSet) |
| **Playwright 5-Flow E2E** | `npm run test:e2e` | **5 passed**: PIN login, add expense, PHI-warned sale, auto-approved attendance, WebAuthn settlement attestation |
| **axe-core Accessibility** | `npm run test:a11y` | **3 specs / 5 screens passed** (`0` critical violations across `/`, `/login`, dashboard, `/attendance`, `/market`) |
| **k6 Load Test** | `k6 run tests/load/login-dashboard.k6.js` | 15 VUs: `100%` checks passed, dashboard `p95 = 353.95 ms`, login `p95 = 2.31 s` |
| **Schema API Docs Generator** | `npm run docs:api` | Generates [`docs/api.generated.md`](docs/api.generated.md) from Zod route/service schemas |

GitHub Actions (`.github/workflows/ci.yml`) runs `typecheck`, `lint`, `npm test`, and both production builds on every push. Husky (`.husky/pre-commit`) blocks commits that fail `typecheck` or `lint`.

---

## Deployment

- **Server (Render)**: Node 22 web service (`server`), health check `/api/v1/health/ready`, external cron jobs (`SUPPORTED_JOBS`) authenticated via `x-job-secret`.
- **Client (Vercel)**: Vite PWA built from repository root with `/api/*` rewrite in `vercel.json`.
- Step-by-step runbooks: [`docs/deploy.md`](docs/deploy.md) and [`docs/runbook.md`](docs/runbook.md).

---

## Documentation Index

- [`FARM_ARCHITECTURE.md`](FARM_ARCHITECTURE.md) — System & accounting architecture overview
- [`docs/architecture.md`](docs/architecture.md) — Mermaid system, offline sync, and ER diagrams
- [`docs/api.generated.md`](docs/api.generated.md) — Auto-generated Zod endpoint & schema reference (265 endpoints, 78 schemas)
- [`docs/api.md`](docs/api.md) — Narrative API guide & conventions
- [`docs/schema.md`](docs/schema.md) — MongoDB collections & indexes
- [`docs/decisions.md`](docs/decisions.md) — Architectural Decision Records
- [`CHANGELOG.md`](CHANGELOG.md) — Release history (`v1.0.0` – `v2.0.0`)
