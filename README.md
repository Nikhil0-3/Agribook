# AgriBook 2.0

The product is **AgriBook** (the codebase was formerly named KrishiOS).

Farm accounting for Indian farmers who work with partners and hire labour. Four role-scoped portals share one API: **Farmer (Owner)**, **Partner**, **Worker**, and **Super Admin**.

## Prerequisites

- **Node.js** `>= 20.0` (tested on `v22.5.1`) and **npm** `>= 10`
- **MongoDB Atlas** cluster (or a local MongoDB **replica set**, required for multi-document Mongoose transactions in expenses, sales, attendance approval, and farm provisioning)

## Environment Variables

Copy `server/.env.example` to `server/.env` and fill in the required values (configure your client host proxy/rewrites separately if needed):

### Server (`server/.env`)

| Variable | Required | Default | Where to Get It |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production` |
| `PORT` | Yes | `3000` | Port bound by Express server |
| `MONGODB_URI` | Yes | — | MongoDB Atlas -> Database -> Connect -> Drivers (`mongodb+srv://...`) |
| `JWT_SECRET` | Yes | — | Generate 64-char hex via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `JWT_REFRESH_SECRET` | Yes | — | Generate a separate 64-char hex string using the same command |
| `CLIENT_ORIGIN` | Yes | `http://localhost:5173` | Comma-separated frontend origins allowed by CORS |
| `APMC_API_KEY` | Optional | `""` | [data.gov.in](https://data.gov.in/) account API key for APMC mandi rates |
| `APMC_RESOURCE_ID` | Optional | `9ef84268-d588-465a-a308-a864a43d0070` | data.gov.in Agmarknet dataset resource UUID |
| `WEATHER_API_KEY` | Optional | `""` | [OpenWeatherMap](https://openweathermap.org/api) API key (NASA POWER still runs when blank) |
| `UPLOAD_DIR` | Optional | `uploads` | Local upload storage path |
| `SEED_ADMIN_PHONE` | Optional | `""` (`9999999999` in example) | Initial Super Admin login phone (required when running `npm run seed`) |
| `SEED_ADMIN_PIN` | Optional | `""` (`1234` in example) | Initial Super Admin password/PIN (required when running `npm run seed`) |
| `ALLOW_DEMO_SEED` | Optional | `""` (`true` in example) | Must NOT be enabled in production; blocks `seed:demo` when not `true` or `NODE_ENV=production` |
| `TRUST_PROXY` | Optional | `1` | Reverse-proxy hop count for Express `trust proxy` |
| `RATE_LIMIT_GLOBAL` | Optional | `300` (prod) / `5000` (dev) | Max requests per 15 minutes per IP |
| `RATE_LIMIT_LOGIN` | Optional | `5` (prod) / `50` (dev) | Max failed login attempts per 15 minutes per IP+phone |

### Client (`client`)

- Uses relative `/api/v1` base URL (proxied in development via `client/vite.config.js` to `http://localhost:3000`, and rewritten in production via `vercel.json`). No secrets live in client env.

## Quick Start (Local Development)

1. **Install dependencies** (root, server, and client):
   ```bash
   npm run setup
   ```
   Note: during `server` install on a fresh clone, `mongodb-memory-server`'s `postinstall` downloads and caches the local MongoDB binary (~662 MB on Windows into `node_modules/.cache/mongodb-memory-server`) for running the test suite offline. Allow this download to finish before continuing.

2. **Create `server/.env` from the template** and fill in `MONGODB_URI`, `JWT_SECRET`, and `JWT_REFRESH_SECRET` (plus `SEED_ADMIN_PHONE` / `SEED_ADMIN_PIN` if running `npm run seed`):
   ```bash
   cp server/.env.example server/.env
   ```
   (On Windows PowerShell: `Copy-Item server/.env.example server/.env`)

3. **Seed master crops, expense categories, and Super Admin**:
   ```bash
   npm run seed
   ```
   Optional — also seed the demo farm (`Shivneri Farms`, worked-example `Rs 70,500` ledger, and 3-year Mango orchard; requires `ALLOW_DEMO_SEED=true`):
   ```bash
   npm run seed:demo
   ```

4. **Start both the API server and Vite client**:
   ```bash
   npm run dev
   ```
   - Web Client: `http://localhost:5173`
   - API Server (health check): `http://localhost:3000/api/v1/health`

## Verification Commands

- **Typecheck (server + client)**:
  ```bash
  npm run typecheck
  ```
- **Lint + i18n key check (server + client + `check:i18n`)**:
  ```bash
  npm run lint
  ```
- **Server Vitest suite** (runs against local `mongodb-memory-server`; no Atlas connection needed):
  ```bash
  npm test
  ```
- **End-to-End HTTP Smoke Test** (start server first):
  ```bash
  npm run smoke
  ```

## Demo Credentials (`Shivneri Farms`)

| Role | Phone | PIN / Password | Notes |
| --- | --- | --- | --- |
| **Farmer (Owner)** | `9800000001` | `1234` | Tomato cycle shows Rs 70,500 owed to Ramesh; Mango orchard shows solo financials |
| **Partner (Ramesh)** | `9800000002` | `1234` | Scoped to Tomato partnership; writes become Change Requests |
| **Worker 1 (Ganesh)** | `9800000011` | `1234` | Mobile-first Marathi Worker portal (`/worker`) |
| **Worker 2 (Sunita)** | `9800000012` | `1234` | Worker portal |
| **Worker 3 (Vikas)** | `9800000013` | `1234` | Worker portal |
| **Super Admin** | `9999999999` | `1234` | Cross-farm portal (`/admin`), authenticates via password field |

## Deployment

- **Server (Render / Fly.io)**:
  - Build/run with [server/Dockerfile](server/Dockerfile) or [render.yaml](render.yaml).
  - `render.yaml` configures both the web service (`GET /api/v1/health`) and the daily `krishios-mandi-sync` cron (`0 3 * * *` UTC / `08:30` IST).
  - Never set `ALLOW_DEMO_SEED=true` in production.
- **Client (Vercel)**:
  - Configured in [vercel.json](vercel.json) with SPA fallback rewrite to `/index.html` and `/api/*` rewrite to the deployed API origin (replace `krishios-api.onrender.com` with your deployed API hostname).

## Folder Map

```text
.
├── client/                  # React 18 + Vite PWA + Tailwind + i18next frontend
│   └── src/
│       ├── api/             # Axios client (with offline outbox interceptor) & React Query hooks
│       ├── components/      # UI primitives (ui/), layout shells, and domain widgets
│       ├── contexts/        # Auth context bridging Zustand store
│       ├── hooks/           # Capability & helper hooks
│       ├── lib/             # IndexedDB outbox, sync engine, INR formatters, nav, permissions
│       ├── locales/         # Complete English (en.json) & Marathi (mr.json) dictionaries
│       ├── pages/           # Lazy-loaded role screens (Farmer, Partner, Worker, Admin, Reports)
│       └── stores/          # Zustand auth and offline stores
├── server/                  # Node 20 + Express 4 + TypeScript + Mongoose 8 backend
│   └── src/
│       ├── assets/fonts/    # Bundled NotoSans & NotoSansDevanagari TTF fonts for PDFKit
│       ├── config/          # Zod-validated env, pino logger, PDF i18n label defaults
│       ├── db/              # Mongoose models, scope helpers, templates, seed & demo seed scripts
│       ├── jobs/            # node-cron jobs (expire requests, APMC mandi sync, overdue receivables)
│       ├── middleware/      # JWT/share-token auth, capabilities, rate limiter, audit context
│       ├── routes/          # Thin REST routers mounted under /api/v1
│       ├── services/        # Pure business logic, transactions, PDFKit, weather, mandi, reports & Vitest specs
│       └── utils/           # Error classes, async wrapper, integer paise & date helpers
├── scripts/
│   └── smoke.ts             # Multi-role HTTP smoke test (`npm run smoke`)
└── docs/
    ├── api.md               # Complete /api/v1 endpoint reference
    ├── schema.md            # MongoDB collections, constraints, and indexes
    └── decisions.md         # Architectural Decision Records (ADRs)
```
