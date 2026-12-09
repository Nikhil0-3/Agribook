# AgriBook 2.0 — Complete Deployment Runbook

This runbook takes AgriBook from a bare Git repository to a running production deployment using:
- **MongoDB Atlas** (database)
- **Cloudflare R2 / S3** (receipt & bill photos)
- **Render** (Node Web Service API)
- **Vercel** (Vite React PWA frontend)
- **External Scheduler** (cron-job.org HTTP triggers)

---

## 1. MongoDB Atlas Setup

1. Create an account at [cloud.mongodb.com](https://cloud.mongodb.com) and deploy a cluster in **AWS `ap-south-1 (Mumbai)`** (`M0` Free Tier for sandbox/early trials, `M10+` with Cloud Backup enabled for live farm data).
2. Under **Database Access -> Add New Database User**, create an app user (for example `agribook_app`) with a random 24+ character password and **Read and write to any database** (or `readWrite` on database `agribook`).
3. Under **Network Access -> Add IP Address**, allow **`0.0.0.0/0`**:
   - **Why `0.0.0.0/0`:** Render Web Services on the Free and Starter plans use dynamic outbound IP addresses that change on every deploy or restart. Without `0.0.0.0/0`, Atlas drops database connections immediately after Render restarts. Protect the cluster with a strong random DB password and never commit `.env` or `MONGODB_URI`.
4. Under **Database -> Connect -> Drivers -> Node.js**, copy the SRV URI (`mongodb+srv://agribook_app:<PASSWORD>@<cluster>.mongodb.net/agribook?retryWrites=true&w=majority`).
5. Under **Backup** (`M10+`), verify automated snapshots are turned on.

---

## 2. S3 / Cloudflare R2 Storage Setup (Uploads)

Render's local container disk is ephemeral and resets on every deploy. Configure `UPLOAD_DRIVER=s3` so uploaded bill and receipt photos persist.

1. Create a bucket (for example `agribook-uploads`) in Cloudflare R2 (or AWS S3 / Backblaze B2) in **APAC / Mumbai**.
2. Enable **Public Access** (Public Development URL or custom subdomain) and copy the `https://...` base URL for `S3_PUBLIC_BASE_URL`.
3. Add a bucket CORS policy allowing `GET` and `HEAD` from your Vercel domain.
4. Generate an S3 API token with read/write access and record `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_REGION` (`auto` for R2).

---

## 3. Generate Application Secrets & VAPID Keys

Run these commands once on your laptop before configuring Render and Vercel:

```bash
# 1. Access JWT secret
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 2. Refresh JWT secret (generate a second distinct value)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 3. Job runner shared secret (used in x-job-secret header)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 4. Self-hosted Web Push VAPID key pair (free, no paid provider)
npx --prefix server web-push generate-vapid-keys --json
```

Save the generated `publicKey` and `privateKey` from step 4 cleanly; you will set both on Render and `VITE_VAPID_PUBLIC_KEY` on Vercel.

---

## 4. Render Setup (Backend API)

1. Open [dashboard.render.com](https://dashboard.render.com) -> **New -> Web Service** -> connect this Git repository.
2. Configure the Web Service settings:
   - **Runtime:** `Node`
   - **Root Directory:** `server`
   - **Build Command:**
     `npm install --legacy-peer-deps --include=dev --no-audit --no-fund && npm run build`
   - **Start Command:** `node dist/index.js`
   - **Health Check Path:** `/api/v1/health/ready`

### Why those exact build flags are required
- `--legacy-peer-deps`: avoids the npm arborist peer-dependency resolution crash during install in CI containers.
- `--include=dev`: mandatory when Render builds with `NODE_ENV=production`, because npm would otherwise skip `devDependencies` (`typescript` and `@types/*`) that `tsc` needs during `npm run build`.

### Free Plan Caveat
> **Important:** Render's **Free** plan spins down after **15 minutes of inactivity** and takes **about a minute (45–60 seconds) to wake** on the next incoming request. Because sleeping services terminate all in-process timers and `DISABLE_CRON=true` disables `node-cron`, an **external scheduler (Section 7) is mandatory, not optional**, to keep daily jobs running reliably (or upgrade to Starter to eliminate cold starts).

---

## 5. Production Gotchas (Read Before Setting Domains & Keys)

> [!CAUTION]
> **Gotcha 1 — `WEBAUTHN_RP_ID` Domain Lock:** `WEBAUTHN_RP_ID` **must equal the exact deployed frontend hostname** (no `https://`, no port, no trailing slash — e.g. `agribook.vercel.app` or `app.agribook.in`). Registered fingerprint/WebAuthn credentials are cryptographically bound to this RP ID by the browser. Changing the domain later — including switching from `*.vercel.app` to a custom domain — **invalidates every registered fingerprint device**, and all users must click `"Unlock with fingerprint"` again after signing in with their PIN.

> [!CAUTION]
> **Gotcha 2 — `VAPID_PUBLIC_KEY` / `VITE_VAPID_PUBLIC_KEY` Pair Lock:** `VAPID_PUBLIC_KEY` on Render and `VITE_VAPID_PUBLIC_KEY` on Vercel **must be the exact same public key paired with `VAPID_PRIVATE_KEY`**. Vite bakes `VITE_*` variables into static JavaScript bundles at build time. Changing `VAPID_PUBLIC_KEY` on the server without redeploying Vercel causes Web Push subscription registration to **fail silently** on client browsers (and any existing subscriptions signed against the old key will stop delivering until re-subscribed).

---

## 6. Complete Environment Variable Reference

Every server variable is validated by `server/src/config/env.ts`. **The server refuses to boot (`process.exit(1)`) if a required variable is missing or if a forbidden production variable (`SEED_ADMIN_PIN`, `ALLOW_DEMO_SEED=true`) is set.**

- `NODE_ENV`: Runtime mode (`production` on Render); example `production`.
- `PORT`: **Supplied automatically by Render** (Express binds `process.env.PORT`; do not hardcode a conflicting port in production dashboards); example `3000`.
- `MONGODB_URI`: MongoDB Atlas connection string with database name; example `mongodb+srv://user:pass@cluster.mongodb.net/agribook?retryWrites=true&w=majority`.
- `JWT_SECRET`: Access token signing secret (16+ chars, never placeholder); generate via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `JWT_REFRESH_SECRET`: Refresh token signing secret (must differ from `JWT_SECRET`); generate via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `CLIENT_ORIGIN`: Exact deployed frontend HTTPS origin(s), comma-separated, never `*` in production; example `https://your-app.vercel.app`.
- `VAPID_PUBLIC_KEY`: Self-hosted Web Push public key matching `VITE_VAPID_PUBLIC_KEY`; generate via `npx --prefix server web-push generate-vapid-keys`.
- `VAPID_PRIVATE_KEY`: Self-hosted Web Push private key paired with `VAPID_PUBLIC_KEY`; generate via `npx --prefix server web-push generate-vapid-keys`.
- `VAPID_SUBJECT`: Contact `mailto:` or HTTPS URL sent in VAPID headers; example `mailto:support@agribook.app`.
- `WEBAUTHN_RP_ID`: Deployed frontend hostname for fingerprint unlock (no scheme/path); example `your-app.vercel.app`.
- `VITE_VAPID_PUBLIC_KEY`: **(Vercel client env var — set before first build)** Public VAPID key identical to `VAPID_PUBLIC_KEY`; example `BAT8...`.
- `JOB_SECRET`: Shared secret required in `x-job-secret` header for `/api/v1/jobs/run/:job`; generate via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `DISABLE_CRON`: Disables in-process `node-cron` so Render instances rely cleanly on external HTTP cron; set to `"true"`.
- `TRUST_PROXY`: Express reverse-proxy hop count so rate limiting reads client `X-Forwarded-For`; set to `"1"` on Render.
- `RATE_LIMIT_GLOBAL`: Global IP rate limit per 15 minutes; default `300` in production (`5000` in development).
- `RATE_LIMIT_LOGIN`: Failed login attempts allowed per 15 minutes per IP+phone; default `5` in production (`50` in development).
- `APMC_API_KEY`: Optional free data.gov.in Agmarknet API key for daily mandi prices; leave blank if unregistered (`"no_key"` skip logged).
- `APMC_RESOURCE_ID`: data.gov.in Agmarknet dataset resource UUID; default `9ef84268-d588-465a-a308-a864a43d0070`.
- `MARKET_DAILY_SYNC_BUDGET`: Daily limit on live/manual mandi sync runs per UTC day; default `200`.
- `WEATHER_API_KEY`: Optional OpenWeatherMap API key (falls back cleanly to free NASA POWER forecast when blank); example `""`.
- `UPLOAD_DRIVER`: Photo storage driver (`s3` on Render, `local` on localhost); example `s3`.
- `UPLOAD_DIR`: Local upload folder when `UPLOAD_DRIVER=local`; default `uploads`.
- `UPLOAD_PUBLIC_BASE_URL`: Optional base URL prefix for local uploads behind a reverse proxy; default `""`.
- `S3_ENDPOINT`: S3-compatible endpoint URL (Cloudflare R2 / Backblaze B2; blank for AWS S3); example `https://<acct>.r2.cloudflarestorage.com`.
- `S3_REGION`: Storage region (`auto` for Cloudflare R2); default `auto`.
- `S3_BUCKET`: Bucket name for uploaded receipts and bills; example `agribook-uploads`.
- `S3_ACCESS_KEY_ID`: Bucket API access key ID; example `<token_access_key>`.
- `S3_SECRET_ACCESS_KEY`: Bucket API secret access key; example `<token_secret_key>`.
- `S3_PUBLIC_BASE_URL`: Public HTTPS CDN/bucket URL returned in `bill_photo_url` / `receipt_photo_url`; example `https://pub-xxxx.r2.dev`.
- `S3_FORCE_PATH_STYLE`: Use path-style S3 URLs (`true` for R2/B2/MinIO, `false` for AWS S3); default `true`.
- `WHATSAPP_PROVIDER`: Optional WhatsApp notification provider (`noop`, `gupshup`, or `msg91`); default `noop` (disabled/free).
- `WHATSAPP_API_KEY`: Optional WhatsApp gateway API key; default `""` (not required).
- `WHATSAPP_SENDER`: WhatsApp sender label when enabled; default `AgriBook`.
- `WHATSAPP_TEMPLATE_NAMESPACE`: Optional WhatsApp template namespace for `msg91`; default `""`.
- `SEED_ADMIN_PHONE`: Optional phone used only when running the laptop seed CLI; leave unset on Render (`""`).
- `SEED_ADMIN_PIN`: **MUST BE EMPTY / UNSET IN PRODUCTION** — server refuses to start in `NODE_ENV=production` if set.
- `ALLOW_DEMO_SEED`: **MUST BE EMPTY / `"false"` IN PRODUCTION** — server refuses to start in `NODE_ENV=production` if `"true"`.

---

## 7. Vercel Setup (Frontend PWA)

1. Update [`vercel.json`](../vercel.json) so `/api/(.*)` points to your exact Render service URL:
   ```json
   {
     "source": "/api/(.*)",
     "destination": "https://<your-render-service>.onrender.com/api/$1"
   }
   ```
2. Open [vercel.com](https://vercel.com) -> **Add New -> Project** -> import the repository:
   - **Framework Preset:** `Vite`
   - **Root Directory:** **repository root** (`./` — **do NOT** set it to `client`, because [`vercel.json`](../vercel.json) at the repo root runs `cd client && npm ci && npm run build` and outputs `client/dist`).
3. Under **Environment Variables**, set the **only** client build variable **before triggering the first build**:
   - `VITE_VAPID_PUBLIC_KEY` = exact same string as `VAPID_PUBLIC_KEY` on Render.
4. Deploy. Go back to Render and set `CLIENT_ORIGIN` and `WEBAUTHN_RP_ID` to the Vercel HTTPS domain.

### How the `/api` rewrite works & common failure signature
- **Same-origin proxy:** The React app sends all API calls relatively to `/api/v1/...`. Vercel's rewrite proxies `/api/*` directly to Render, so the browser never performs a cross-origin XHR/fetch request and CORS preflight does not apply.
- **Wrong hostname failure signature:** If the Render hostname in [`vercel.json`](../vercel.json) is misspelled or points to a non-existent Render service, the SPA shell still loads normally from Vercel's CDN, `/api/*` requests fail or return `index.html` fallback content, and **every dashboard/list loads cleanly as an empty screen showing blank numbers**.

---

## 8. External Scheduler Setup (`DISABLE_CRON=true`)

With `DISABLE_CRON=true` set on Render, **nothing runs automatically on any schedule unless an external scheduler (such as [cron-job.org](https://cron-job.org/)) triggers the HTTP job endpoint**.

Configure **all six** supported jobs in `SUPPORTED_JOBS` with:
- **HTTP Method:** `POST`
- **Timezone:** `Asia/Kolkata` (IST)
- **Required Header:** `x-job-secret: <JOB_SECRET>`

| Job | Schedule (IST) | Cron Expression (IST) | Method | URL | Header |
| --- | --- | --- | --- | --- | --- |
| `mandi-sync` | 08:30 IST daily | `30 8 * * *` | `POST` | `https://<render-host>/api/v1/jobs/run/mandi-sync` | `x-job-secret: <JOB_SECRET>` |
| `mandi-retention` | 08:45 IST daily | `45 8 * * *` | `POST` | `https://<render-host>/api/v1/jobs/run/mandi-retention` | `x-job-secret: <JOB_SECRET>` |
| `expire-requests` | Every hour at `:00` IST | `0 * * * *` | `POST` | `https://<render-host>/api/v1/jobs/run/expire-requests` | `x-job-secret: <JOB_SECRET>` |
| `overdue-receivables` | 09:15 IST daily | `15 9 * * *` | `POST` | `https://<render-host>/api/v1/jobs/run/overdue-receivables` | `x-job-secret: <JOB_SECRET>` |
| `monthly-summary` | 09:00 IST on 1st of month | `0 9 1 * *` | `POST` | `https://<render-host>/api/v1/jobs/run/monthly-summary` | `x-job-secret: <JOB_SECRET>` |
| `daily-expense-reminder` | 19:00 IST daily | `0 19 * * *` | `POST` | `https://<render-host>/api/v1/jobs/run/daily-expense-reminder` | `x-job-secret: <JOB_SECRET>` |

> Keep external cron timeouts >= 30s so jobs wake a sleeping Render Free instance cleanly and still receive `202 Accepted` (`{ "data": { "run_id": "...", "job": "...", "accepted_at": "..." } }`).

---

## 9. Seeding From a Laptop (Never on Render)

Run one-time initial seeding from your workstation against the Atlas URI so `SEED_ADMIN_PIN` and `ALLOW_DEMO_SEED` are **never** stored on Render:

```bash
# 1. Seed Maharashtra village gazetteer, crop masters, and global categories
MONGODB_URI="<ATLAS_URI>" PORT=3000 JWT_SECRET="<TEMP_32_HEX>" JWT_REFRESH_SECRET="<TEMP_32_HEX>" CLIENT_ORIGIN="https://<your-vercel-domain>" \
  npm --prefix server run seed:villages

# 2. Seed initial Super Admin account (production)
MONGODB_URI="<ATLAS_URI>" PORT=3000 JWT_SECRET="<TEMP_32_HEX>" JWT_REFRESH_SECRET="<TEMP_32_HEX>" CLIENT_ORIGIN="https://<your-vercel-domain>" \
  SEED_ADMIN_PHONE="9999999999" SEED_ADMIN_PIN="<STRONG_TEMPORARY_PIN>" \
  npm --prefix server run seed

# 3. Optional staging/sandbox demo farm ONLY (NEVER run against a live customer database; it deletes and recreates Shivneri Farms)
MONGODB_URI="<STAGING_ATLAS_URI>" PORT=3000 JWT_SECRET="<TEMP_32_HEX>" JWT_REFRESH_SECRET="<TEMP_32_HEX>" CLIENT_ORIGIN="https://<your-staging-domain>" \
  NODE_ENV=development ALLOW_DEMO_SEED=true \
  npm --prefix server run seed:demo
```

**Why seeding must NOT run on the server:**
1. `server/src/config/env.ts` explicitly rejects `NODE_ENV=production` startup whenever `SEED_ADMIN_PIN` is non-empty or `ALLOW_DEMO_SEED=true`, preventing default/static admin credentials from lingering in container env vars.
2. `seed-demo.ts` destructively deletes and recreates its tenant dataset (`Shivneri Farms`); blocking `NODE_ENV=production` prevents accidental data wipe in production.

---

## 10. Five Post-Deploy Smoke Checks

Run these five checks after every deployment:

1. **Readiness probe (`GET /api/v1/health/ready`):** Verify Render responds `HTTP 200` with `{"data":{"status":"ready","db":"connected",...}}` (both direct Render URL and proxied `https://<vercel-host>/api/v1/health/ready`).
2. **Vercel rewrite JSON check:** Open `https://<vercel-host>/login` and verify `https://<vercel-host>/api/v1/health` returns JSON (not HTML `index.html`) and renders populated login/home screens with zero blank dashboard numbers once signed in.
3. **Job endpoint auth + enqueue:** Confirm `POST https://<render-host>/api/v1/jobs/run/mandi-sync` returns `401` without `x-job-secret`, and returns `202 Accepted` when sent with `-H "x-job-secret: $JOB_SECRET"`.
4. **Auth, session & security flows:** Log in via PIN on the deployed HTTPS Vercel URL, confirm `Stay signed in` stores the refresh token cleanly, grant notifications or tap `"Send test notification"` in Settings, and verify `"Unlock with fingerprint"` registers against the exact `WEBAUTHN_RP_ID`.
5. **Storage & photo persistence:** Upload a test bill photo on a draft expense (or run `npm --prefix server run storage:check` with production S3 env vars) and confirm `bill_photo_url` is a reachable `https://` R2/S3 URL that opens cleanly after a browser refresh.
