# AgriBook 2.0 — Staging & Production Deployment Runbook

This guide walks step-by-step through deploying **MongoDB Atlas** (database), **Cloudflare R2 / S3** (receipt & bill photo storage), **Render** (Docker API service), **Vercel** (React PWA), and an external **Cron Trigger**.

---

## 1. MongoDB Atlas Setup (Database, Backups, Allowlist & Restore Test)

### A. Create the cluster & database user
1. Sign in to [cloud.mongodb.com](https://cloud.mongodb.com) -> **Create** a new Cluster (`M10` recommended for production / continuous backups; `M0` Free Tier works for staging with manual `mongodump` snapshots).
2. Choose **Region**: `ap-south-1 (Mumbai)` on AWS (nearest to Maharashtra farms and Render Singapore/Mumbai).
3. Go to **Database Access -> Add New Database User**:
   - Authentication Method: **Password**.
   - Username: `krishios_app`, generate a strong random password.
   - Database User Privileges: **Read and write to any database** (or `readWrite` on database `krishios`).

### B. Configure backups
1. On **M10+** clusters: open **Cluster -> Backup** tab -> toggle **Cloud Backup** **ON** -> set snapshot schedule (daily snapshot retained 7 days, weekly retained 4 weeks) and enable **Point-in-Time Restore** if needed.
2. On **M0** staging clusters: scheduled Cloud Backups are unavailable on M0, so run a daily `mongodump --uri="$MONGODB_URI" --archive=backup-$(date +%F).gz --gzip` from a secure runner or upgrade to M2/M10 before live farm data.

### C. Configure Network Access (IP Allowlist)
1. Go to **Network Access -> Add IP Address**.
2. In **Render -> your service -> Connect -> Outbound IP Addresses**, copy every static outbound IP listed by Render and add each CIDR (`/32`) cleanly in Atlas **Network Access**.
3. If your Render tier does not yet have static outbound IPs enabled on staging, temporarily add `0.0.0.0/0` **only on non-production staging** with a 20+ char database password and replace it with Render's static IPs before onboarding customers.

### D. Get connection URI & seed one-time reference data
1. Go to **Database -> Connect -> Drivers -> Node.js** -> copy the SRV URI and insert your password and DB name (`krishios`):
   `mongodb+srv://krishios_app:<PASSWORD>@<cluster>.mongodb.net/krishios?retryWrites=true&w=majority`
2. Run initial one-time seeding from your workstation (never leave `SEED_ADMIN_PIN` or `ALLOW_DEMO_SEED` in Render env vars!):
   ```bash
   # Seed global crops, expense categories, and Maharashtra village gazetteer
   MONGODB_URI="<ATLAS_URI>" npm --prefix server run seed:villages
   MONGODB_URI="<ATLAS_URI>" SEED_ADMIN_PHONE="9999999999" SEED_ADMIN_PIN="<CHANGE_THIS>" npm --prefix server run seed
   ```
3. Immediately verify existing photo references before/after migration:
   ```bash
   MONGODB_URI="<ATLAS_URI>" npm --prefix server run migrate:uploads
   ```

### E. Mandatory Backup Restore Test (Staging Drill)
1. Create a temporary staging cluster (`krishios-restore-test`) in Atlas **Database -> Create**.
2. Open your primary cluster -> **Backup -> Snapshots -> Restore** on the latest snapshot -> choose **Restore to another cluster** -> select `krishios-restore-test`.
3. Once restore completes (`100%`), connect with `mongosh` or a read-only check script and verify core collection counts (`farms`, `crop_cycles`, `expenses`, `sales`, `partner_ledgers`, `villages`) match production.
4. Delete the `krishios-restore-test` cluster when finished and record the date of the drill.

---

## 2. S3-Compatible Storage Setup (Cloudflare R2 / Backblaze B2 / AWS S3)

Uploaded expense bill photos (`bill_photo_url`) and sale receipts (`receipt_photo_url`) must persist outside Render's ephemeral container filesystem.

### Cloudflare R2 example (zero egress fees)
1. Cloudflare Dashboard -> **R2 Object Storage -> Create bucket** -> name it `krishios-staging-uploads` (Location hint: **APAC**).
2. Open the bucket -> **Settings -> Public Development URL** (or connect custom subdomain `https://uploads.yourdomain.com`) -> enable **Public Access** and copy the `https://...` base URL for `S3_PUBLIC_BASE_URL`.
3. Under **Settings -> CORS Policy**, add:
   ```json
   [
     {
       "AllowedOrigins": ["https://your-staging-app.vercel.app"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"]
     }
   ]
   ```
4. Back on **R2 Overview -> Manage R2 API Tokens -> Create API token**:
   - Permissions: **Object Read & Write** scoped to `krishios-staging-uploads`.
   - Copy **Access Key ID** (`S3_ACCESS_KEY_ID`), **Secret Access Key** (`S3_SECRET_ACCESS_KEY`), and S3 endpoint (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com` -> `S3_ENDPOINT`).

*(Backblaze B2 & AWS S3 work identically: set `UPLOAD_DRIVER=s3`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT` (`""` for standard AWS S3), `S3_FORCE_PATH_STYLE=true` for R2/B2 or `false` for AWS virtual-hosted URLs, and `S3_PUBLIC_BASE_URL`.)*

---

## 3. Render Backend Service (`krishios-api`)

1. Open [dashboard.render.com](https://dashboard.render.com) -> **New -> Web Service** (or **Blueprints -> New Blueprint Instance** pointing to [`render.yaml`](../render.yaml)).
2. Configure the Web Service:
   - **Root Directory**: `server`
   - **Runtime**: `Docker` (`Dockerfile` path `./Dockerfile`, uses `node:22-alpine`)
   - **Instance Type**: **Starter** (always-on; avoids the Free Tier 15-minute sleep that stalls scheduled jobs and first-request logins)
   - **Health Check Path**: `/api/v1/health/ready` (returns `503` whenever MongoDB is unreachable; liveness `/health` and `/api/v1/health` always return `200` when Express is listening)
3. Generate two 64-char secrets locally if not auto-generated by Render:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Configure **Environment Variables** in Render:

| Variable | Staging / Production Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Required |
| `PORT` | `3000` | Matches `Dockerfile` `EXPOSE 3000` |
| `TRUST_PROXY` | `1` | Required so rate limiter & `req.ip` read `X-Forwarded-For` behind Render proxy |
| `MONGODB_URI` | `mongodb+srv://...` | Required Atlas URI |
| `JWT_SECRET` | 64-char random hex | Required; server exits if missing or placeholder |
| `JWT_REFRESH_SECRET` | 64-char random hex | Required; different secret from `JWT_SECRET` |
| `CLIENT_ORIGIN` | `https://your-staging-app.vercel.app` | Exact Vercel HTTPS URL only — **never `*`** |
| `UPLOAD_DRIVER` | `s3` | Required for persistent storage |
| `S3_ENDPOINT` | `https://<acct>.r2.cloudflarestorage.com` | Leave blank for standard AWS S3 |
| `S3_REGION` | `auto` | Use `auto` for R2, region name for S3/B2 |
| `S3_BUCKET` | `krishios-staging-uploads` | Bucket name |
| `S3_ACCESS_KEY_ID` | `<token_access_key>` | Bucket write credential |
| `S3_SECRET_ACCESS_KEY` | `<token_secret_key>` | Bucket secret credential |
| `S3_PUBLIC_BASE_URL` | `https://pub-xxxx.r2.dev` | Public URL stored in DB |
| `S3_FORCE_PATH_STYLE` | `true` | `true` for R2/B2/MinIO, `false` for AWS S3 |
| `DISABLE_CRON` | `true` | Disables in-process `node-cron` so external scheduler triggers jobs cleanly |
| `JOB_SECRET` | 64-char random hex | Required to authorize `POST /api/v1/jobs/run/:job` |
| `APMC_API_KEY` | `<data.gov.in key>` | Optional mandi sync key |
| `APMC_RESOURCE_ID` | `9ef84268-d588-465a-a308-a864a43d0070` | Agmarknet resource ID |
| `WEATHER_API_KEY` | `<OpenWeatherMap key>` | Optional current + 5-day weather key |
| `RATE_LIMIT_GLOBAL` | `300` | Requests per 15 min per IP in production |
| `RATE_LIMIT_LOGIN` | `5` | Wrong PIN attempts per 15 min per IP+phone |
| `ALLOW_DEMO_SEED` | **NEVER SET** (or `"false"`) | **Server refuses `NODE_ENV=production` startup if `"true"`** |
| `SEED_ADMIN_PIN` | **NEVER SET** | **Server refuses `NODE_ENV=production` startup if non-empty** |

5. Deploy and verify `https://<your-render-service>.onrender.com/health` returns `{"data":{"status":"ok",...}}` and `/api/v1/health/ready` returns `{"data":{"status":"ready","db":"connected",...}}`.

---

## 4. Vercel Frontend PWA Setup (`client`)

1. Sign in to [vercel.com](https://vercel.com) -> **Add New -> Project** -> import the repository.
2. Verify root [`vercel.json`](../vercel.json):
   - **Build Command**: `cd client && npm ci && npm run build`
   - **Output Directory**: `client/dist`
   - Notice the rewrite `/api/(.*)` -> `https://krishios-api.onrender.com/api/$1` (update that URL in `vercel.json` if your Render hostname differs, OR set `VITE_API_BASE_URL`).
3. In **Vercel Project -> Settings -> Environment Variables**:
   - `VITE_API_BASE_URL`: `https://<your-render-service>.onrender.com/api/v1` (or omit if using matching same-origin `/api/*` rewrite in `vercel.json`).
4. Add Custom Staging Domain:
   - Go to **Project -> Settings -> Domains -> Add** -> enter e.g. `staging.krishios.app`.
   - Copy the DNS `CNAME` (`cname.vercel-dns.com`) record to your DNS provider and wait for **Valid Configuration** (TLS certificate issued automatically).
5. Copy the final `https://...` Vercel URL back into Render's **`CLIENT_ORIGIN`** env var (no trailing slash) and redeploy Render if changed.

---

## 5. External Cron Triggers

Because Render Web Services should run `DISABLE_CRON=true` (and free/restarted instances drop `node-cron` timers), schedule external HTTP POST triggers carrying `x-job-secret: <JOB_SECRET>`:

| Job Endpoint | Schedule (UTC) | Schedule (IST) | Purpose |
| --- | --- | --- | --- |
| `POST /api/v1/jobs/run/mandi-sync` | `0 3 * * *` | `08:30 IST` daily | Sync all Maharashtra APMC rates |
| `POST /api/v1/jobs/run/expire-requests` | `0 * * * *` | Every hour | Expire stale partner approval requests |
| `POST /api/v1/jobs/run/overdue-receivables` | `45 3 * * *` | `09:15 IST` daily | Notify owners of 15+ day unpaid sales |

Example curl check:
```bash
curl -fsS -X POST \
  -H "x-job-secret: $JOB_SECRET" \
  https://agribook-api.onrender.com/api/v1/jobs/run/mandi-sync
```

### Setting up cron-job.org (production schedule)

1. Create a free account on [cron-job.org](https://cron-job.org/) and click **Create cronjob**.
2. Set **Title** to `AgriBook Mandi Sync (Daily)` and **URL** to:
   `https://agribook-api.onrender.com/api/v1/jobs/run/mandi-sync`
3. Under **Execution schedule**, select **Custom** / **Daily**, choose **Timezone: Asia/Kolkata**, and set **08:30** (`0 3 * * *` UTC).
4. Under **Advanced -> Request Method**, select `POST`.
5. Under **Advanced -> Headers**, add:
   - Key: `x-job-secret`
   - Value: your Render `JOB_SECRET` environment variable value
6. Save and click **Test run**; verify HTTP `202 Accepted` (`{ "data": { "accepted": true, "job": "mandi-sync" } }`) and check **Market -> Refresh Status** in the app for the updated sync timestamp.
7. Repeat steps 1–6 for `expire-requests` (hourly: `0 * * * *`) and `overdue-receivables` (`45 3 * * *` UTC / `09:15 IST`).

---

## 6. Post-Deploy Verification Checklist

- [ ] `GET /health` returns HTTP `200` with `status: "ok"`.
- [ ] `GET /api/v1/health/ready` returns HTTP `200` with `status: "ready"` and `db: "connected"` (and returns `503` if Mongo access is paused).
- [ ] CORS check from browser on Vercel staging origin succeeds (`Access-Control-Allow-Origin` matches **only** your Vercel domain; requests from another arbitrary origin are rejected).
- [ ] `POST /api/v1/jobs/run/mandi-sync` without `x-job-secret` returns `401`; with valid `x-job-secret`, returns HTTP `202` and updates market sync status.
- [ ] Create an expense with a bill photo on the Vercel frontend -> inspect DB/API response `bill_photo_url` -> confirm it is an `https://` R2/S3 URL (never a local path) and opens cleanly in browser.
- [ ] Run `npm --prefix server run migrate:uploads` -> confirm `total_local_path_docs: 0`.
- [ ] Confirm `ALLOW_DEMO_SEED` and `SEED_ADMIN_PIN` are absent from Render env vars.
- [ ] **Log in as each of the four roles** (owner, partner, worker, super admin) on the deployed Vercel URL and verify dashboards, crop cycles, attendance, and admin panels load cleanly.
