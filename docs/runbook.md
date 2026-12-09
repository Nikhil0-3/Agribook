# AgriBook 2.0 — Operations Runbook

Standard operating procedures for rotating credentials, restoring backups, and diagnosing production incidents.

---

## 1. Rotating `APMC_API_KEY` and `WEATHER_API_KEY`

### Symptom
Market price sync logs authentication errors (`upstream_status: 401/403` from data.gov.in) or weather forecast falls back continuously to NASA POWER / stale cache because the OpenWeatherMap key was revoked or expired.

### Steps
1. Generate or copy the replacement key from the respective portal:
   - `APMC_API_KEY`: [data.gov.in](https://data.gov.in/) -> Profile -> My API Keys -> regenerate key.
   - `WEATHER_API_KEY`: OpenWeatherMap -> API Keys -> create/copy new key.
2. Open **Render -> `agribook-api` -> Environment**, update `APMC_API_KEY` and/or `WEATHER_API_KEY`, and save (**Save Changes** triggers a Render redeploy automatically).
3. Wait for `/api/v1/health/ready` to return HTTP `200`, then trigger a fresh mandi sync manually:
   ```bash
   curl -fsS -X POST -H "x-job-secret: $JOB_SECRET" https://<render-host>/api/v1/jobs/run/mandi-sync
   ```
4. Poll `GET /api/v1/jobs/runs/<run_id>` (with `x-job-secret`) and open the **Weather** screen on the app to confirm current weather loads.

### Expected result
- `mandi-sync` completes with `status: "succeeded"` and `upstream_status: 200` (or `no_data_from_source` only if upstream has not published today's sheet yet).
- **Market** updates `last_sync_at`; **Weather** stops showing degraded fallback notices.

### If it still fails
- Check Render logs for `upstream_status` and `upstream_body_snippet` (`403` or `Invalid API key` confirms a copy-paste mismatch or unactivated key on data.gov.in/OWM).
- Temporarily clear `WEATHER_API_KEY` (`""`) on Render if OpenWeatherMap is throttled: the weather service automatically falls back to free NASA POWER forecasts with zero downtime.

---

## 2. Rotating the VAPID Key Pair (Web Push)

### Symptom
Push notifications need key rotation due to suspected leak of `VAPID_PRIVATE_KEY` or credential hygiene, or browsers fail to receive Web Push deliveries with VAPID signature errors.

### Steps
1. Generate a new VAPID key pair:
   ```bash
   npx --prefix server web-push generate-vapid-keys --json
   ```
2. Update Render **Environment** on `agribook-api` with the new `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (keep `VAPID_SUBJECT=mailto:support@agribook.app`) and allow Render to restart.
3. Update **Vercel -> Project Settings -> Environment Variables**: replace `VITE_VAPID_PUBLIC_KEY` with the exact new `VAPID_PUBLIC_KEY`.
4. **Trigger a fresh Vercel production deployment** (with build cache cleared if necessary) so Vite bakes the new `VITE_VAPID_PUBLIC_KEY` into `client/dist`. **Restarting Render alone will break push subscriptions.**
5. Optionally purge stale `push_subscriptions` bound to the old key (or wait for `401/410` auto-cleanup on send):
   ```bash
   mongosh "$MONGODB_URI" --eval "db.push_subscriptions.deleteMany({})"
   ```
6. Open the updated web app, hard-reload so the new service worker takes control, and verify `Settings -> Send test notification`.

### Expected result
- `GET /api/v1/notifications/push/status` returns the new `vapid_public_key` matching `VITE_VAPID_PUBLIC_KEY` in the Vercel bundle.
- Existing logged-in users automatically re-subscribe cleanly on next app open (`subscribeBrowserAndSync`), and `POST /api/v1/notifications/push/test` succeeds (`sent: 1`).

### If it still fails
- Verify in browser DevTools (`Application -> Service Workers`) that no old cached bundle still contains the previous `VITE_VAPID_PUBLIC_KEY`.
- Confirm Render logs do not emit `PUSH_NOT_CONFIGURED` or `401/403` from FCM/Mozilla push endpoints (which indicates a mismatch between `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VITE_VAPID_PUBLIC_KEY`).

---

## 3. Restoring From a MongoDB Atlas Backup

### Symptom
Accidental bulk corruption, bad manual migration, or operator incident requiring point-in-time or snapshot database recovery.

### Steps
1. Open [cloud.mongodb.com](https://cloud.mongodb.com) -> **Clusters -> Backup -> Snapshots**.
2. First validate on a **staging / temporary cluster** (`Restore -> Choose cluster -> agribook-restore-verify`) so production is not overwritten blindly.
3. Wait for Atlas snapshot restore (`100%`), connect to the restored cluster with `mongosh`, and compare document counts across core collections (`farms`, `users`, `crop_cycles`, `expenses`, `sales`, `partner_ledgers`, `spray_logs`).
4. Once verified, put Render in maintenance mode (scale down or pause `DISABLE_CRON` external cron triggers) to stop concurrent writes.
5. Restore onto the primary cluster (or swap `MONGODB_URI` on Render to the verified restored cluster URI) -> redeploy/restart Render.
6. Resume external cron jobs on cron-job.org and run the five smoke checks in [`deploy.md`](./deploy.md).

### Expected result
- `GET /api/v1/health/ready` returns `200` `{ status: "ready", db: "connected" }`.
- Partner ledger balances and cycle totals match pre-incident snapshots.

### If it still fails
- If `health/ready` returns `503` after pointing to a new Atlas cluster, verify **Atlas Network Access (`0.0.0.0/0`)** and **Database Access** credentials on that new cluster.
- Run `npm --prefix server run migrate:uploads` to ensure no restored photo fields reference missing S3 objects.

---

## 4. Diagnosing a Login That Takes ~45 Seconds

### Symptom
A user taps Sign In on the phone or desktop login screen and sees `"Signing in..."` spin for 40–60 seconds before either succeeding or timing out (`NETWORK_ERROR` / `504`).

### Steps
1. Test `GET https://<render-host>/api/v1/health/ready` with `curl -w "\ntime_total:%{time_total}\n"` from a terminal.
   - If the first request takes 35–60s and the immediate second request takes <0.5s, **Render Free plan spin-down** caused the delay.
2. Check **Render -> Logs** around the slow login timestamp:
   - Look for `"AgriBook API listening"` or `"Connected to MongoDB Atlas"` right at the user's login timestamp (confirms cold container wake).
   - Check if `TRUST_PROXY` is missing or `"0"` (rate-limiter logs many IPs as one shared proxy IP).
3. Check **Atlas -> Metrics**: inspect CPU/connections on M0 Free clusters if MongoDB connection handshake itself takes >5s.

### Expected result
- On warm instances, `POST /api/v1/auth/login` responds in `< 600ms`.
- Upgrading Render to **Starter** (`render.yaml`) or enabling an external 10–14 min keep-alive ping removes cold-start 45s logins; long-lived 30-day refresh sessions + fingerprint unlock also avoid hitting `/auth/login` repeatedly.

### If it still fails
- If warm requests STILL take >10s, check Render logs for `MongoServerSelectionError` / Atlas cluster pause (`M0` pauses after 60 days of zero traffic) or slow `CLIENT_ORIGIN` / network routing between Render region and Atlas `ap-south-1`.

---

## 5. Diagnosing Stale Market Prices (`no_data_from_source`)

### Symptom
The **Market** screen displays `"No fresh prices published today. Showing <older date> prices"` instead of today's prices, or shows outdated prices from several days ago.

### Steps
1. Open the browser or API and inspect `GET /api/v1/market/sync-status` (or query `market_sync_runs` / `job_runs`).
2. Check the latest run's `status`, `rows_upserted`, `upstream_status`, and `upstream_body_snippet`:
   - If `status === "no_data_from_source"`, the upstream data.gov.in endpoint returned HTTP 200 with 0 records (common before ~08:30 IST, on mandi holidays/Sundays, or when Agmarknet delays publishing) OR returned an error snippet cleanly preserved without advancing `last_sync_at`.
3. Check Render logs for `"Global mandi sync returned zero rows from source"` alongside `upstream_status` and `upstream_body_snippet`.
4. Confirm `DISABLE_CRON=true` has a matching active `mandi-sync` cron at `08:30 IST` on cron-job.org (and that `APMC_API_KEY` is non-empty on Render).
5. Trigger a manual refresh as an owner on the Market screen or via `POST /api/v1/jobs/run/mandi-sync`.

### Expected result
- Once data.gov.in publishes records for the day, `status` becomes `"succeeded"`, `rows_upserted > 0`, `last_sync_at` advances, and the Market table updates.
- Whenever 0 rows are returned, `last_sync_at` intentionally does **not** advance so farmers never see a false `"Live"` indicator.

### If it still fails
- If `upstream_status` is `401`/`403`, rotate `APMC_API_KEY` (Procedure 1).
- If `APMC_RESOURCE_ID` changed upstream on data.gov.in, update `APMC_RESOURCE_ID` on Render and re-test.
- If `429 SYNC_BUDGET_EXHAUSTED` appears on manual UI refreshes, check `MARKET_DAILY_SYNC_BUDGET` (default `200`) and inspect whether an external script is hitting `POST /api/v1/market/refresh?live=1` in a loop.

---

## 6. Diagnosing a Fingerprint Prompt That Does Not Appear

### Symptom
After a successful PIN login on a phone or laptop with biometrics, the user never sees `"Unlock with fingerprint"`, OR clicking `"Unlock"` silently drops back to the PIN pad without triggering the OS fingerprint/Face ID sheet.

### Steps
1. Verify the page is served over **HTTPS** (`https://...` on Vercel, or `http://localhost` in dev). Browser WebAuthn throws `SecurityError` on plain `http://` LAN IPs (for example `http://192.168.x.x`), causing silent fallback to the PIN pad by design.
2. Check `WEBAUTHN_RP_ID` on Render:
   - Open Render env vars and confirm `WEBAUTHN_RP_ID` matches `window.location.hostname` **exactly** (for example `agribook.vercel.app`, NOT `https://agribook.vercel.app/` and NOT an old preview URL).
   - If the domain was changed from `*.vercel.app` to a custom domain, existing device credentials were issued for the old RP ID and cannot be used on the new domain.
3. Verify the browser has an enrolled platform authenticator:
   - In browser DevTools Console run:
     `await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`
   - If `false`, the OS/browser has no fingerprint/screen-lock authenticator enrolled (common in headless/VM browsers or phones without a device screen lock set).
4. Check Settings (`Settings -> Fingerprint & Device Security` and refresh tokens):
   - If the user unchecked `"Stay signed in on this device"` or cleared site data, `refresh_token` in `localStorage` is gone, so `/login` correctly asks for PIN instead of biometric unlock.
   - Use `"Forget this device"` -> sign in with PIN -> re-enable `"Unlock with fingerprint"`.

### Expected result
- `isUserVerifyingPlatformAuthenticatorAvailable()` returns `true` on HTTPS with a matching `WEBAUTHN_RP_ID`.
- Completing `"Unlock with fingerprint"` writes a `webauthn_credentials` document on the server (`action: "WEBAUTHN_REGISTER"` in `audit_logs`) and subsequent new browser visits prompt biometric `"Unlock"` seamlessly.

### If it still fails
- Check Render logs and browser Network tab for `POST /api/v1/auth/webauthn/register/verify` or `/login/verify` returning `400/401` (`"RP ID mismatch"` or `"origin"` error): fix `WEBAUTHN_RP_ID` and `CLIENT_ORIGIN` on Render, then re-register once via `"Forget this device"`.
