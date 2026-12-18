# AgriBook v2 API Reference

All endpoints are prefixed with `/api/v1`.

## Response Envelope

- Success: `{ "data": <payload>, "meta"?: { "page": 1, "limit": 20, "total": 0 } }`
- Error: `{ "error": { "code": "<ERROR_CODE>", "message": "<human message>", "fields": { "<field>": "<reason>" } } }`

All money fields use integer paise (`*_paise`). Dates accept `YYYY-MM-DD` (stored at 00:00 UTC) or ISO strings. Create (`POST`) endpoints accept optional `client_uuid` for idempotent retries. List (`GET`) endpoints paginate with `?page=1&limit=20` (max `200`).

---

## Health

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Public | Returns `{ status, db, version, uptime }`. |
| `GET` | `/api/v1/health/ready` | Public | Readiness probe pinging MongoDB (`200` or `503`). |
| `GET` | `/api/v1/health/market` | Public | MongoDB-only mandi freshness check meant for an external uptime monitor (`200 ok`, `503 stale` / `never_synced`). |

## Auth & Users

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/otp/request` | Public (rate limited) | Generate a 6-digit OTP (valid 10m, max 3/hr); returns `{ sent, expires_in_seconds, code? }` (`code` only when `NODE_ENV !== 'production'`). |
| `POST` | `/api/v1/auth/otp/verify` | Public (rate limited) | Verify `{ phone, code, farmSlug? }`; returns `{ token, refresh_token, needs_pin, user, farm, capabilities }`. |
| `POST` | `/api/v1/auth/login` | Public (5 wrong attempts / 15m per IP+phone) | Authenticate with `{ phone, pin, farmSlug?, remember_me? }` (or `{ phone, password, remember_me? }` for `superadmin` only); returns 15m access token + rotated refresh token (`30d` for owner/partner/worker/manager, `7d` for superadmin, or `12h` when `remember_me: false`). |
| `POST` | `/api/v1/auth/refresh` | Public | Rotate `{ refresh_token }` and return a fresh session (`token`, `refresh_token`, `user`, `farm`, `capabilities`). |
| `GET` | `/api/v1/auth/webauthn/credentials` | Authenticated | List caller's registered WebAuthn biometric credentials for device unlock. |
| `POST` | `/api/v1/auth/webauthn/register/options` | Authenticated | Generate WebAuthn platform-authenticator registration options (`challenge` valid 5m). |
| `POST` | `/api/v1/auth/webauthn/register/verify` | Authenticated | Verify and save WebAuthn credential (`{ response, device_label? }`) tied to user and device (no PIN stored). |
| `DELETE` | `/api/v1/auth/webauthn/credentials/:id` | Authenticated | Remove caller's device WebAuthn credential ("Forget this device"). |
| `POST` | `/api/v1/auth/webauthn/login/options` | Public (rate limited) | Look up active credential from `{ allowCredentials | credential_id | refresh_token? }` and return WebAuthn authentication options (no phone or refresh token required). |
| `POST` | `/api/v1/auth/webauthn/login/verify` | Public (rate limited) | Resolve user from `response.id` in `webauthn_credentials`, verify WebAuthn assertion, and issue a fresh session (`{ response, remember_me? }`) without requiring PIN entry or a prior refresh token. |
| `POST` | `/api/v1/auth/webauthn/failure-log` | Public (rate limited) | Record client WebAuthn failure (`{ credential_id?, error_name?, reason, stage? }`) in server `pino` logs for diagnostics while falling back silently on UI. |
| `POST` | `/api/v1/auth/logout` | Authenticated | Clear stored refresh token hash for the current user. |
| `POST` | `/api/v1/auth/set-pin` | Authenticated | Set 4-digit PIN after OTP onboarding (`{ pin }`). |
| `GET` | `/api/v1/auth/me` | Authenticated | Return `{ user, farm, capabilities }`. |
| `POST` | `/api/v1/auth/users` | `user.manage` | Owner creates `partner`, `worker`, or `manager` (or superadmin creates any role) with hashed PIN. |
| `GET` | `/api/v1/auth/users` | `user.manage` | Paginated list of users within farm scope with `last_reset` audit info. |
| `PATCH` | `/api/v1/auth/users/:id` | `user.manage` | Update user fields (`name`, `phone`, `role`, `language`, `is_active`) within farm scope. |
| `POST` | `/api/v1/auth/users/:id/reset-pin` | `authenticated` (10/hr/actor) | Reset a 4-digit PIN (`owner` on own farm, `partner`/`worker` self-only, `superadmin` any non-superadmin; `404` across farms), revoke all refresh tokens, mark `must_change_pin`, and record `RESET_PIN` audit log. |
| `DELETE` | `/api/v1/auth/users/:id` | `user.manage` | Soft-deactivate user (`is_active = false`) and record audit row. |

## Plots

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/plots` | `cycle.read` | List active plots in farm scope (`page`, `limit`). |
| `POST` | `/api/v1/plots` | `cycle.write` | Create plot (`name`, `survey_no`, `area`, `area_unit`, `village`, `soil_type`, `ownership`, `lease_rent_paise`, `lat`, `lng`, `notes`). |
| `GET` | `/api/v1/plots/:id` | `cycle.read` | Get single plot by ID. |
| `PUT` | `/api/v1/plots/:id` | `cycle.write` | Update plot fields. |
| `DELETE` | `/api/v1/plots/:id` | `cycle.close` | Soft-archive plot (`is_active = false`) and record audit row. |
| `GET` | `/api/v1/plots/:id/cycles` | `cycle.read` | List crop cycles for a plot (partner scoped to own partnerships). |
| `POST` | `/api/v1/plots/:id/cycles` | `cycle.write` | Create crop cycle on a plot. |

## Crops & Crop Cycles

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/crops/master` | `cycle.read` | List global crop master catalog. |
| `GET` | `/api/v1/crops` | `cycle.read` | List crop cycles (`plot_id`, `status`, `page`, `limit`). Partners see only their own partnership cycles. |
| `POST` | `/api/v1/crops` | `cycle.write` | Create crop cycle. |
| `GET` | `/api/v1/crops/:id` | `cycle.read` | Get crop cycle by ID (partners requesting another partner's cycle receive `404`). |
| `PUT` | `/api/v1/crops/:id` | `cycle.write` | Update crop cycle (blocked if `settled`). |

## Workers

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/workers` | `worker.read` | List farm worker users (`is_active`, `page`, `limit`). |
| `POST` | `/api/v1/workers` | `worker.write` | Create worker user (`name`, `phone`, `pin`, `language`). |
| `GET` | `/api/v1/workers/summary` | `worker.read` | Return active worker count and labor summary (`*_paise`). |
| `GET` | `/api/v1/workers/:id` | `worker.read` | Get single worker user by ID. |
| `PUT` | `/api/v1/workers/:id` | `worker.write` | Update worker fields. |
| `DELETE` | `/api/v1/workers/:id` | `worker.write` | Soft-deactivate worker (`is_active = false`) and record audit row. |

## Attendance

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/attendance` | `attendance.read` | List attendance rows (`worker_id`, `plot_id`, `cycle_id`, `crop_year`, `work_date`, `status`). Workers see only own rows; partners requesting non-partner `cycle_id` receive `404`. |
| `POST` | `/api/v1/attendance` | `attendance.write` | Create attendance row (`wage_paise`, `rate_paise`, `overtime_paise`, `client_uuid`). |
| `GET` | `/api/v1/attendance/:id` | `attendance.read` | Get single attendance row by ID (scoped to own records for workers/partners). |
| `PUT` | `/api/v1/attendance/:id` | `attendance.write` | Update attendance row (blocked if `void`). |
| `POST` | `/api/v1/attendance/:id/void` | `attendance.approve` | Void attendance row with required `{ reason }` and write audit row. |
| `DELETE` | `/api/v1/attendance/:id` | `attendance.approve` | Void attendance row and write audit row. |

## Expenses

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/expenses` | `expense.read` | List expenses (`plot_id`, `cycle_id`, `category_id`, `paid_by_user_id`, `crop_year`, `date_from`, `date_to`, `status`). Partners requesting another partner's `cycle_id` receive `404`. |
| `POST` | `/api/v1/expenses` | `expense.write` | Create expense (`cycle_id`, `category_id`, `amount_paise`, `paid_by_user_id`, `client_uuid`). |
| `GET` | `/api/v1/expenses/:id` | `expense.read` | Get single expense by ID (partner scoped to own cycles). |
| `PUT` | `/api/v1/expenses/:id` | `expense.write` | Update expense (blocked if `void`). |
| `POST` | `/api/v1/expenses/:id/void` | `expense.void` | Void expense with required `{ reason }` and write audit row. |
| `DELETE` | `/api/v1/expenses/:id` | `expense.void` | Void expense and write audit row. |

## Worker Payments

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/payments` | `worker.read` or `attendance.read` | List worker payments (`worker_id`, `type`, `status`). Workers see only own payments. |
| `POST` | `/api/v1/payments` | `payment.write` | Create worker payment (`worker_id`, `type`, `amount_paise`, `mode`, `client_uuid`). |
| `GET` | `/api/v1/payments/:id` | `worker.read` or `attendance.read` | Get single worker payment by ID. |
| `PUT` | `/api/v1/payments/:id` | `payment.write` | Update worker payment (blocked if `void`). |
| `POST` | `/api/v1/payments/:id/void` | `payment.write` | Void worker payment with required `{ reason }` and write audit row. |
| `DELETE` | `/api/v1/payments/:id` | `payment.write` | Void worker payment and write audit row. |

## Sales / Revenue

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/revenue` | `sale.read` | List sales (`cycle_id`, `plot_id`, `crop_year`, `grade`, `date_from`, `date_to`, `status`). Partners requesting another partner's `cycle_id` receive `404`. |
| `POST` | `/api/v1/revenue` | `sale.write` | Create sale (`cycle_id`, `quantity`, `gross_paise`, `net_paise`, `client_uuid`). |
| `GET` | `/api/v1/revenue/:id` | `sale.read` | Get single sale by ID (partner scoped to own cycles). |
| `PUT` | `/api/v1/revenue/:id` | `sale.write` | Update sale (blocked if `void`). |
| `POST` | `/api/v1/revenue/:id/void` | `sale.write` | Void sale with required `{ reason }` and write audit row. |
| `DELETE` | `/api/v1/revenue/:id` | `sale.write` | Void sale and write audit row. |

## Dashboard, Market & Weather

| Method | Path | Capability / Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/dashboard?season=` | `report.read` | Aggregated farm summary (`onboarding`, `obligations` partner/worker/receivable balances, `featured_cycle` profit & `cost_per_kg_paise`, `attention` pending approvals / active PHI blocks / market sync status, `summary`, `expense_by_category`, `monthly_spend`, recent items), optionally filtered by `season`. |
| `GET` | `/api/v1/market/dashboard` | Authenticated | Fetch APMC mandi price list (`mandis`, `commodities`). |

## Plots, Crop Cycles & Farm Settings

### Plots
- `GET /api/v1/plots?page=1&limit=20&season=&include_inactive=false` (`cycle.read`)
  - Returns paginated active plots for the scoped farm, each enriched with `active_cycle` (`id`, `crop_name`, `season_label`, `status`, `total_expense_paise`, `total_revenue_paise`, `net_paise`).
- `POST /api/v1/plots` (`cycle.write`)
  - Creates a plot (`name`, `survey_no`, `area`, `area_unit`, `village`, `soil_type`, `ownership`, `lease_rent_paise`, `lat`, `lng`, `notes`).
- `GET /api/v1/plots/:id?season=` (`cycle.read`)
  - Returns plot details along with `cycles` array showing per-cycle `total_expense_paise`, `total_revenue_paise`, and `net_paise`.
- `PATCH /api/v1/plots/:id` (`cycle.write`)
  - Updates plot metadata (rejects archived plots with `409 PLOT_ARCHIVED`).
- `DELETE /api/v1/plots/:id` (`cycle.close`)
  - Soft-archives a plot with `reason` (never hard-deletes).

### Crop Cycles
- `GET /api/v1/cycles?page=1&limit=20&plot_id=&status=&season=` (`cycle.read`)
  - Returns scoped cycles (filtered optionally by `plot_id`, `status`, `season`) with `total_expense_paise`, `total_revenue_paise`, and `net_paise`.
- `GET /api/v1/cycles/seasons` (`cycle.read`)
  - Returns distinct non-empty `season_label` strings for scoped cycles, ordered newest first.
- `POST /api/v1/cycles` (`cycle.write`)
  - Body: `{ plot_id, crop_id?, crop_name?, variety?, mode?, season_label?, planting_date?, expected_harvest_date?, area?, has_partnership?, notes? }`.
  - Validates that `batch` cycles include `expected_harvest_date`; `orchard` cycles do not require one.
- `GET /api/v1/cycles/:id` (`cycle.read`)
  - Returns cycle details, `summary` (`total_expense_paise`, `total_revenue_paise`, `net_paise`, `partner_count`, `worker_days`, `last_activity_date`), `cost_breakdown`, and `recent_activity` computed in a single MongoDB aggregation.
- `GET /api/v1/cycles/:id/years` (`cycle.read`)
  - Single-aggregation breakdown by `crop_year` ascending (`crop_year`, `expense_count`, `total_expenses_paise`, `establishment_paise`, `maintenance_paise`, `revenue_count`, `total_revenue_paise`, `net_paise`, `harvest_kg`, `cost_per_kg_paise`, `has_harvest`, `first_activity`, `last_activity`).
- `GET /api/v1/cycles/:id/orchard-summary` (`cycle.read`)
  - Returns `years[]`, `lifetime` (`total_expenses_paise`, `total_revenue_paise`, `net_paise`, `harvest_kg`, `cost_per_kg_paise`, `year_count`, `first_year`, `last_year`), `cumulative[]` running totals, `break_even_year`, `establishment_paise`, `maintenance_paise`, and `average_annual_maintenance_paise`.
- `PATCH /api/v1/cycles/:id` (`cycle.write`)
  - Updates cycle fields; returns `409 CYCLE_SETTLED` if the cycle is already `settled`.
- `POST /api/v1/cycles/:id/harvest` (`cycle.write`)
  - Marks a cycle `harvested`; returns `409 SPRAY_PHI_BLOCKED` with `safe_harvest_date` if an active spray pre-harvest interval window has not elapsed.
- `POST /api/v1/cycles/:id/close` (`cycle.close`)
  - Transitions a cycle to `settled`. Returns `409 CYCLE_CLOSE_BLOCKED` listing exact pending change requests or unapproved attendance (`draft` / `submitted`) blockers when any exist.

### Current Farm
- `GET /api/v1/farms/current` (`farm.manage`)
  - Returns the authenticated user's farm details and settings.
- `GET /api/v1/farms/current/usage` (`farm.manage`)
  - Returns current farm plan (`free` | `starter` | `pro` | `enterprise`), next plan unlocks, WhatsApp upgrade URL, and `used`/`limit`/`plan` rows for `farms`, `users`, `plots`, `active_cycles`, `photos`, `exports`, and `push`.
- `PATCH /api/v1/farms/current` (`settings.manage`)
  - Updates `name`, `village`, `district`, `area_unit`, `language`, and `settings` (`day_hours`, `overtime_multiplier`, `labour_advance_limit_paise`, `transport_as_deduction`, `worker_self_mark`, `mandi_transport_paise_per_qtl_km`, `road_distance_factor`, `orchard_year_start_month`).

## Partnerships & Split Rules

- `GET /api/v1/partnerships/template` (`partnership.read`)
  - Returns the farm's active expense categories with default split percentages (`farmer_pct`, `partner_pct`, `bearer`).
- `GET /api/v1/cycles/:id/partners` (`partnership.read`)
  - Lists partnerships attached to the cycle (partners only see their own partnership).
- `POST /api/v1/cycles/:id/partners` (`partnership.write`)
  - Body: `{ partner_user_id? | new_partner?: { name, phone, pin }, revenue_share_pct, approval_required?, rules? }`.
  - Creates partner user if `new_partner` is supplied, creates the partnership, copies category defaults onto `split_rules` starting at `cycle.planting_date`, and validates total partner revenue shares on the cycle do not exceed `100`.
- `GET /api/v1/partnerships/:id` (`partnership.read`)
  - Returns partnership details, active rules, and `cycle_expense_count`. Returns `404` for any other partner.
- `PATCH /api/v1/partnerships/:id` (`partnership.write`)
  - Updates `revenue_share_pct` (rejecting if total on cycle exceeds `100`) or `approval_required`.
- `GET /api/v1/partnerships/:id/rules` (`partnership.read`)
  - Returns `active_rules` and full rule `history` per category.
- `PUT /api/v1/partnerships/:id/rules` (`partnership.write`)
  - Body: `{ effective_from, reason, rules: [{ category_id, farmer_pct, partner_pct, bearer? }] }`.
  - Validates every rule sums to `100` (naming offending category on `400`), prevents overlapping date ranges (`400 RULE_DATE_OVERLAP`), closes prior open rules at `effective_from - 1 day`, and inserts the new effective rule rows without rewriting history.
- `GET /api/v1/partnerships/:id/fairness` (`partnership.read`)
  - Single-aggregation fairness computation returning `{ partner_revenue_share_paise, partner_expense_share_paise, partner_profit_paise, farmer_profit_paise, partner_share_of_profit_pct, total_revenue_paise, total_expense_paise, total_profit_paise, has_actuals, category_actuals }`.
- `POST /api/v1/partnerships/:id/close` (`partnership.settle`)
  - Closes a partnership (`status = 'closed'`).

## Expenses, Partner Ledger & Settlement

### Expenses
- `GET /api/v1/expenses?cycle_id=&category_id=&paid_by_user_id=&date_from=&date_to=&status=&page=1&limit=20` (`expense.read`)
  - Returns paginated expenses with populated category/payer/plot/cycle fields and `allocations`. Pass `status=all` to include voided rows.
- `POST /api/v1/expenses` (`expense.write`)
  - Runs in a Mongoose transaction: validates `cycle_id`, `category_id`, `amount_paise > 0`, `paid_by_user_id`, `expense_date`, idempotent on `client_uuid`, rejects settled/void cycles, creates `expense_allocations` per party (`rule_snapshot` + `share_pct`), writes `partner_ledger` lines when `has_partnership` is true, links `attendance_ids` for labour categories, and logs an audit row.
- `GET /api/v1/expenses/:id` (`expense.read`)
  - Returns expense details and its `allocations`.
- `PATCH /api/v1/expenses/:id` (`expense.write`)
  - Supports optimistic concurrency via optional `expected_updated_at`; concurrent offline edits return `409 VERSION_CONFLICT` with `fields.server_record` unless `force_overwrite: true` is confirmed. If `amount_paise`, `category_id`, `expense_date`, or `paid_by_user_id` changes on an editable entry, voids the original and creates a corrected expense referencing `replaces_expense_id`.
- `POST /api/v1/expenses/:id/conflict-resolve` (`expense.write`)
  - Body: `{ resolution: 'keep_server' | 'keep_mine', loser_payload?, expected_updated_at?, note? }`. Records an `OFFLINE_CONFLICT_RESOLVED` audit row with the losing offline payload when resolving a sync conflict.
- `POST /api/v1/expenses/:id/void` (`expense.void`)
  - Marks expense `void` with `reason`, creates `is_reversal: true` ledger lines, and writes an audit row.

### Partner Ledger & Settlement
- `GET /api/v1/partnerships/partners` (`partnership.write`)
  - Lists all farm partners with phone, attached cycles, total net balance sentence (`summary_sentence`), registered WebAuthn credential count, and last credential reset metadata.
- `POST /api/v1/partnerships/partners/:userId/invite-device` (`partnership.write`)
  - Sends an in-app notification inviting the partner to register device fingerprint unlock (`INVITE_PARTNER_DEVICE` audit log).
- `GET /api/v1/partnerships/:id/ledger?from=&to=` (`partnership.read`)
  - Returns ledger lines oldest first with `running_balance_paise`, `total_debit_paise`, `total_credit_paise`, `balance_paise`, `summary_sentence`, settlement attestation fields (`settlement_status`, owner/partner attestation timestamps & methods), and `integrity` hash-chain status.
- `GET /api/v1/partnerships/:id/verify-integrity` (`partnership.read`)
  - Walks the SHA-256 hash chain for the partnership's `partner_ledger` entries from genesis and returns `{ ok, verified_count, total_entries, head_hash, broken_entry }`.
- `POST /api/v1/partnerships/:id/ledger` (`partnership.write`)
  - Records manual partner cash events (`cash_advance`, `cash_received`, `capital_in`, `adjustment`) via `postLedgerLines`.
- `POST /api/v1/partnerships/:id/settle` (`partnership.settle`)
  - Body: `{ amount_paise, mode, date, note?, method? }`. Rejects amounts above `Math.abs(balance)` with `400 SETTLEMENT_EXCEEDS_BALANCE` (`fields.max_amount_paise`). Proposes the settlement (`settlement_status: 'pending'`), opens a 7-day partner dispute window (`settlement_dispute_deadline_at`), records the owner attestation (`owner_attested_at`, `owner_attested_by`, `owner_attested_method`), and notifies the partner. Settling the exact remaining balance closes the partnership (`status: 'closed'`).
- `POST /api/v1/partnerships/:id/settlement/confirm` (`partnership.read`)
  - Partner confirms a pending settlement in-app (`{ method? }`), storing `partner_attested_at`, `partner_attested_by`, and `partner_attested_method`, transitioning `settlement_status` to `'attested'`, and notifying the owner.
- `POST /api/v1/partnerships/:id/settlement/dispute` (`partnership.read`)
  - Partner rejects a settlement within the 7-day window (`{ reason, method? }`), posting a settlement reversal entry, reopening the partnership (`status: 'active'`, `settlement_status: 'disputed'`), and notifying the owner.
- `GET /api/v1/cycles/:id/ledger?from=&to=` (`partnership.read`)
  - Returns ledgers for all scoped partnerships on the cycle.

## Workers, Attendance & Worker Payments

### Workers
- `GET /api/v1/workers` (`worker.read`)
  - Returns farm workers sorted by balance due descending, with `village`, `wage_type`, `daily_rate_paise`, `hourly_rate_paise`, `piece_rate_paise`, `wages_earned_paise`, `payments_made_paise`, `balance_paise`, `advances_outstanding_paise`, and `last_paid_date`.
- `POST /api/v1/workers` (`worker.write`)
  - Creates a farm worker with wage profile.
- `PATCH /api/v1/workers/:id` (`worker.write`)
  - Updates worker profile and rates.
- `GET /api/v1/workers/:id/ledger?from=&to=` (`worker.read`, `attendance.read`)
  - Returns `wages_earned_paise`, `payments_made_paise`, `advances_outstanding_paise`, `balance_paise`, `days_by_cycle`, and chronological `entries` with `running_balance_paise`.
- `GET /api/v1/workers/:id/statement?from=&to=` (`worker.read`, `attendance.read`)
  - Printable worker statement data for the requested date range.

### Attendance
- `GET /api/v1/attendance?worker_id=&cycle_id=&work_date=&from=&to=` (`attendance.read`)
  - Paginated attendance rows with computed `wage_paise` and `overtime_paise`.
- `POST /api/v1/attendance` (`attendance.write`)
  - Marks single attendance row, computes `wage_paise` server-side from worker rates and `farm.settings.day_hours` / `overtime_multiplier`, blocks settled cycles (`409`) and duplicate worker+date+cycle (`409`).
- `POST /api/v1/attendance/bulk` (`attendance.write`)
  - Body: `{ cycle_id, work_date, rows[] }`. Marks all rows inside one transaction.
- `PATCH /api/v1/attendance/:id` (`attendance.write`)
  - Updates draft/submitted attendance row and recomputes server-side wage.
- `POST /api/v1/attendance/approve` & `POST /api/v1/attendance/:id/approve` (`attendance.approve`)
  - Atomically approves the attendance batch and posts one labour `Expense` (`source: 'attendance'`, `attendance_ids` linked), splitting by the active labour rule.

### Worker Payments
- `GET /api/v1/worker-payments` (`worker.read`, `attendance.read`)
- `POST /api/v1/worker-payments` (`payment.write`)
  - Records `settlement`, `advance`, `bonus`, or `deduction`; rejects settlements exceeding `balance + farm.settings.labour_advance_limit_paise`.
- `POST /api/v1/worker-payments/:id/void` (`payment.write`)
  - Voids payment with reason and audit row.

## Sales, Receipts, Receivables & Price Compare

### Sales & Receipts
- `GET /api/v1/sales?cycle_id=&buyer_name=&payment_status=&grade=&date_from=&date_to=&status=` (`sale.read`)
  - Paginated sales list enriched with `received_paise` and `outstanding_paise`.
- `POST /api/v1/sales` (`sale.write`)
  - Validates `quantity`, `rate_paise`, `deductions[]` (`transport | commission | hamali | weighing_shortage | market_fee | grading_loss | other`), computes `gross_paise = round(quantity * rate_paise)` and `net_paise = gross_paise - deductions_total_paise` (rejecting non-positive net and naming offending deduction), posts partner `revenue_share` (on `net_paise`) and `revenue_received` if partner received funds, and audits inside one transaction.
- `GET /api/v1/sales/:id` (`sale.read`)
  - Returns sale details plus `receipts[]`, `received_paise`, and `outstanding_paise`.
- `PATCH /api/v1/sales/:id` (`sale.write`)
  - Updates sale metadata (`buyer_name`, `buyer_type`, `lot_no`, `grade`, `vehicle_no`).
- `POST /api/v1/sales/:id/void` (`sale.write`)
  - Marks sale `void`, writes reversal ledger lines, removes from receivables, and audits.
- `POST /api/v1/sales/:id/receipts` (`sale.write`)
  - Records a partial or full payment against the sale, rejecting amounts above the outstanding balance (`400 RECEIPT_EXCEEDS_BALANCE`), and updates `payment_status` to `partial` or `paid`.

### Receivables & Price Comparison
- `GET /api/v1/receivables` (`sale.read`)
  - Returns unpaid/partial sales grouped by buyer with ageing buckets (`0-15`, `16-30`, `31-60`, `60+` days) and totals.
- `GET /api/v1/reports/price-compare?cycle_id=` (`report.read` or `sale.read`)
  - Compares farm realised rate converted to per-quintal (`1 quintal = 100 kg`) against cached `mandi_prices` modal rate.

## Change Requests & Partner Approval Workflow

- `GET /api/v1/requests?status=&entity=&cycle=` (`owner | partner | superadmin`)
  - Lists change requests scoped to the farm. Partners see only requests they created; farm owners see all requests in their farm. Filterable by `status` (`pending | approved | rejected | withdrawn | expired | all`), `entity` (`expense | sale | receipt | attendance`), and `cycle` (`cycle_id`).
- `POST /api/v1/requests` (`partner | owner | superadmin`)
  - Body: `{ entity_type, entity_id?, action, payload }`. Validates `payload` using the same rules as the direct entity route. When `partnerships.approval_required` is `true`, creates a `pending` change request (`202`) and notifies the farm owner. When `partnerships.approval_required` is `false`, applies directly (`201`) and records `source: "partner"` in `audit_logs`.
- `GET /api/v1/requests/:id` (`owner | partner | superadmin`)
  - Returns one enriched change request (partners may only read their own).
- `POST /api/v1/requests/:id/approve` (`owner | superadmin`)
  - Applies the validated payload through the exact same service as the owner form, sets `applied_at`, writes an audit row, and notifies the partner. Rejects partner self-approval (`403`) and requests for settled cycles (`409`).
- `POST /api/v1/requests/:id/reject` (`owner | superadmin`)
  - Body: `{ note }`. Marks request `rejected`, writes audit log, and notifies the partner.
- `POST /api/v1/requests/:id/withdraw` (`partner | owner | superadmin`)
  - Allows the original requester to withdraw a `pending` request and notifies the farm owner.
- Note: `GET /api/v1/auth/me` also returns `pending_requests_count` (farm-wide pending count for owner/superadmin; own pending count for partner).
- `GET /api/v1/partnerships/mine` (`partnership.read`)
  - Returns the partner's (or farm's) partnerships across cycles with aggregated `total_credit_paise`, `total_debit_paise`, `total_balance_paise`, per-cycle balance, `revenue_share_pct`, and `approval_required`.

## Worker Self-Service & Profile

- `PATCH /api/v1/auth/me` (`authenticated`)
  - Allows any signed-in user (including `worker`) to update only their own `phone` and `language` (`mr | hi | en`), enforcing per-farm phone uniqueness.
- `GET /api/v1/workers/me/active-cycles` (`worker`)
  - Returns `{ id, crop_name, season_label, plot_name }[]` for active cycles when `farm.settings.worker_self_mark` is enabled (empty array when disabled).
- `POST /api/v1/workers/me/self-mark` (`worker`)
  - Posts a `draft` attendance row for today (`status: 'draft'`, optional `photo_url` and `cycle_id`) when `farm.settings.worker_self_mark` is enabled; returns `403` when disabled.
- `POST /api/v1/workers/me/query` (`worker`)
  - Body: `{ attendance_id, work_date, message }`. Creates a farmer notification (`worker_day_query`) attached to the worker's attendance day and logs an audit row.

## Super Admin (Cross-Farm Administration)

All routes under `/api/v1/admin` require `role === 'superadmin'` (`403` for any other role). Users of a suspended farm (`farm.is_active === false`) receive `403 FARM_SUSPENDED` on all requests except `POST /api/v1/auth/logout`.

- `GET /api/v1/admin/farms?search=&status=&district=&page=&limit=` (`superadmin`)
  - Paginated farm directory with owner info, user/cycle counts, and last activity timestamp.
- `POST /api/v1/admin/farms` (`superadmin`)
  - Body: `{ farmName, ownerName, ownerPhone, district, language, plan }`. Atomically creates farm, owner user with generated 4-digit PIN, and copies global expense categories into farm scope; returns one-time credentials.
- `GET /api/v1/admin/farms/:id` (`superadmin`)
  - Returns farm details, usage counters, users list, and last 20 audit rows.
- `GET /api/v1/admin/farms/:id/usage` (`superadmin`)
  - Returns `{ farm_id, plots, cycles, expenses, users, last_activity }`.
- `PATCH /api/v1/admin/farms/:id` (`superadmin`)
  - Suspend (`action: "suspend"`), reactivate (`action: "reactivate"`), or change `plan`; audited.
- `POST /api/v1/admin/impersonate/:userId` (`superadmin`)
  - Returns a 15-minute token containing `impersonated_by` and logs an `IMPERSONATE_USER` audit row naming both superadmin and target user. Subsequent audit rows during impersonation also record `impersonated_by`.
- `GET /api/v1/admin/users?phone=` (`superadmin`)
  - Lookup users across farms by phone number (substring match), returning role, active status, farm metadata, `must_change_pin`, and `last_reset` audit info.
- `POST /api/v1/admin/users/:id/reset-pin` (`superadmin`, 10/hr/actor)
  - Cross-farm PIN reset for any non-superadmin user (`owner`, `partner`, `worker`, `manager`); revokes refresh tokens, sets `must_change_pin`, and logs `RESET_PIN`.
- `POST /api/v1/admin/users/:id/reset-password` (`superadmin`, 10/hr/actor)
  - Cross-farm password reset for any user on any farm (including superadmin); revokes refresh tokens and logs `RESET_PASSWORD`.
- `GET /api/v1/admin/audit?farm_id=&user_id=&entity=&entity_id=&action=&search=&date_from=&date_to=` (`superadmin`)
  - Cross-farm audit log search with farm/user enrichment and `before`/`after` snapshots.
- `GET /api/v1/admin/masters` (`superadmin`) & `PATCH /api/v1/admin/masters/crops/:id`, `PATCH /api/v1/admin/masters/categories/:id` (`superadmin`)
  - Read and update global crop and expense category masters.
- `GET /api/v1/admin/stats` (`superadmin`)
  - Returns `{ total_farms, active_farms, suspended_farms, active_farms_last_7_days, total_users, total_cycles, active_cycles }`.

## APMC Mandi Market Prices

All `/api/v1/market/*` mandi endpoints return `503 MARKET_NOT_CONFIGURED` when `APMC_API_KEY` is missing, and include `arrival_date` and `fetched_at` in every response. `GET /api/v1/auth/me` and login responses include `market_enabled` boolean.

- `POST /api/v1/market/refresh` (`owner | superadmin`)
  - Runs the global state-wide sync (`filters[state]`, once per unique active state, up to 15 pages × 1000 rows per state) from `api.data.gov.in` with 2s retry backoff (max 3 retries), canonicalizes commodity keys while preserving raw `commodity` names, logs upstream HTTP status and first 200 characters of response body, records a `market_sync_runs` row (`started_at`, `finished_at`, `states`, `pages_fetched`, `rows_upserted`, `distinct_commodities`, `distinct_markets`, `duration_ms`, `status`, `upstream_status`, `upstream_body_snippet`, `error`), and shares a 60-second cooldown window globally. When a sync upserts zero rows, it returns `status: "no_data_from_source"` with `upstream_status` / `upstream_body_snippet` and does **not** advance `last_sync_at`. Accepts optional `{ mode: "live" | "manual" }`: `live` bypasses the 6-hour freshness check while preserving the 60s cooldown, logs actor/farm/duration/rows/budget, and enforces `MARKET_DAILY_SYNC_BUDGET` (default `200`, returning `429 SYNC_BUDGET_EXHAUSTED` with `"Today's price refresh limit is used up. Showing saved prices."` plus cached price `data` when reached).
- `GET /api/v1/market/recent?commodity=&market=&days=3` (`authenticated`)
  - Read-only local DB lookup returning one entry per calendar date in the last `N` (`1..30`, default `3`) days sorted newest first: `arrival_date`, `present`, `market`, `district`, `modal_paise`, `min_paise`, `max_paise`, `sample_count`, `delta_paise`, `delta_pct`, and `prev_arrival_date` compared against the previous available date for that same market. Days without data return `present: false` (never filled or interpolated).
- `GET /api/v1/market/sync-runs?limit=20` (`authenticated`)
  - Returns the latest 20 (max 200) global `market_sync_runs` execution logs sorted newest first.
- `GET /api/v1/market/search?q=&category=&district=&date=` (`authenticated`)
  - Read-only local DB search across `commodities` (`canonical_name`, `local_name`, `aliases`) and `mandi_prices`, returning matching commodities with best modal price, market count, `arrival_date`, and `is_fallback_date`.
- `GET /api/v1/market/commodity/:key?district=&date=&days=30&radius_km=150` (`authenticated`)
  - Read-only local DB detail for a canonical commodity key or alias: returns straight-line `distance_km` and estimated `road_distance_km` (`distance_km * settings.road_distance_factor`, default `1.3`), computes estimated `transport_paise` (`Math.round(road_distance_km * rate_paise_per_qtl_km)`, using farm `settings.mandi_transport_paise_per_qtl_km` defaulting to `300` paise/qtl/km) and `net_paise` (`modal_paise - transport_paise`), filters to mandis within straight-line `radius_km` (`50`, `150`, `300`, or `'all'`/`0` for unlimited; default `150`), sorts by `net_paise` descending, marks `is_best_price` only on the top net mandi inside the active radius, and includes `total_mandis_all_radii`, `transport_rate_paise_per_qtl_km`, `road_distance_factor`, the `days`-day **state-level** average modal price trend, and `farm_realised_paise_per_quintal`.
- `GET /api/v1/market/mandis?district=&q=` (`authenticated`)
  - Read-only searchable list of distinct cached mandis with `district`, `state`, `commodity_count`, `latest_arrival_date`, straight-line `distance_km`, and estimated `road_distance_km`.
- `GET /api/v1/market/commodities-master?category=&q=` (`authenticated`) & `PATCH /api/v1/market/commodities-master/:key` (`owner | superadmin`)
  - Lists and edits seeded commodity master records (`canonical_name`, `local_name`, `category`, `aliases[]`, `is_active`).
- `GET /api/v1/market/prices?commodity=&district=&market=&date=&page=&limit=` (`authenticated`)
  - Returns cached `mandi_prices` in integer paise per quintal (`min_paise`, `max_paise`, `modal_paise`, `prev_modal_paise`, `change_paise`), defaulting to the latest available `arrival_date` (or falling back to latest available with `is_fallback_date: true`).
- `GET /api/v1/market/commodities` (`authenticated`)
  - Distinct cached commodities with `arrival_date` and `fetched_at`.
- `GET /api/v1/market/districts?commodity=` (`authenticated`)
  - Distinct cached districts with `arrival_date` and `fetched_at`.
- `GET /api/v1/market/trend?commodity=&market=&days=30` (`authenticated`)
  - Returns up to `days` (max `365`) days of `mandi_prices`, seamlessly blending `mandi_price_monthly` aggregate averages when raw rows older than 90 days have been pruned, plus `farm_realised_paise_per_quintal` for that crop on the current farm.
- `GET /api/v1/market/your-crops` (`authenticated`)
  - Returns one entry per active cycle crop with its latest modal price at the nearest mandi (preferring the farm's district).

## Spray Logs & Pre-Harvest Interval (PHI)

- `GET /api/v1/sprays?cycle_id=&plot_id=&status=` (`cycle.read`)
  - Lists cycle spray logs with computed `safe_harvest_date` (`applied_on + phi_days`), `is_phi_active`, and `days_remaining` countdown.
- `POST /api/v1/sprays` (`cycle.write`)
  - Creates a `spray_logs` entry (`client_uuid` idempotent), computing `safe_harvest_date = applied_on + phi_days` and emitting an audit row.
- `PATCH /api/v1/sprays/:id` & `POST /api/v1/sprays/:id/void` (`cycle.write`)
  - Edits spray metadata/PHI (recomputing `safe_harvest_date`) or voids a spray log with reason + audit row.

## Weather & Saved Places

- `GET /api/v1/weather/current?place_id=` (`authenticated`)
  - Returns cached OpenWeatherMap current conditions (`null` when `WEATHER_API_KEY` is missing) and latest NASA POWER daily reading, plus `as_of` and `stale`.
- `GET /api/v1/weather/forecast?place_id=&days=7` (`authenticated`)
  - Returns 7-day forecast (OpenWeather aggregated daily + NASA POWER agricultural daily fallback, treating `-999` fill values as `null`), computed advisories, `as_of`, and `stale`. Never calls external providers when fresh (<6h) `weather_cache` exists.
- `GET /api/v1/weather/advisories?place_id=&cycle_id=` (`authenticated`)
  - Computes heavy rain (`>=10mm`), fungal humidity (`RH2M >= 85%` & `20-30°C`), heat stress (`T2M_MAX >= 38°C`), and wind drift (`>=15 km/h`) advisories in the user's language, plus optional `cycle_id` pre-harvest spray interval block (`SPRAY_PHI_BLOCKED`).
- `GET /api/v1/places`, `POST /api/v1/places`, `PATCH /api/v1/places/:id`, `DELETE /api/v1/places/:id`, `POST /api/v1/places/:id/default`, `GET /api/v1/places/search?q=` (`authenticated`)
  - Manages the user's saved places (auto-seeding the farm's village via the local `villages` gazetteer or `lgd_taluka_centre` fallback when none exist), enforcing exactly one `is_default` place per user inside a MongoDB transaction. Normalized `source` enum: `pinned | lgd | lgd_taluka_centre | nominatim | openweather | manual`. `POST /api/v1/places` accepts optional `source` and `accuracy_m` (geolocation accuracy in metres), defaulting pinned places to active/default while preserving existing LGD entries for comparison. `GET /api/v1/places/search?q=` returns user `pinned` matches first, then local `villages` with GeoNames (`lgd`) or cached OSM `nominatim` coordinates, then `openweather` Geocoding, then live rate-limited (`<= 1 req/sec`, `AgriBook/2.0` User-Agent, cached in `villages`) OpenStreetMap Nominatim lookup, and finally LGD `"<Village> (approx, taluka centre)"` (`source: "lgd_taluka_centre"`) and built-in Maharashtra presets (`manual`).

## Financial Reports, PDFs & WhatsApp Share

- `GET /api/v1/reports/cycle/:id` (`report.read | cycle.read`)
  - Single-aggregation Crop Cycle P&L: revenue net of deductions, expenses grouped by category and group (`share_pct`), gross profit, total harvested kg, `cost_per_kg_paise` (`null` if no harvest recorded), `break_even_rate_paise`, and `partner_split` when `has_partnership` is true.
- `GET /api/v1/reports/partner/:id?from=&to=` (`report.read | partnership.read`)
  - Partner ledger statement with `opening_balance_paise`, line-by-line `running_balance_paise`, closing sentence (`summary_sentence`, `summary_sentence_mr`), and strict partner self-scoping (`404` for other partners).
- `GET /api/v1/reports/worker/:id?from=&to=` (`report.read | worker.read | attendance.read`)
  - Worker wage & payment statement: approved days/hours/pieces, earned amount, payments/advances, and closing balance.
- `GET /api/v1/reports/cashflow?from=&to=` (`report.read`)
  - Farm money-in vs money-out bucketed by ISO week with cumulative `running_position_paise`.
- `GET /api/v1/reports/receivables` (`report.read | sale.read`)
  - Outstanding receivables ageing by buyer (`0-15`, `16-30`, `31-60`, `60+` days) and total.
- `GET /api/v1/reports/category-spend?season=` (`report.read | expense.read`)
  - Expense spend by category across cycles (optionally filtered by season) with `%` share of total.
- `GET /api/v1/reports/labour-by-employer?cycle_id=` (`report.read | attendance.read`)
  - Approved labour days, hours, pieces, and wages broken down by employer (`farmer` vs `partner`) for a cycle.
- `GET /api/v1/reports/cycle/:id.pdf`, `GET /api/v1/reports/partner/:id.pdf`, `GET /api/v1/reports/worker/:id.pdf`, `GET /api/v1/reports/receivables.pdf`, `GET /api/v1/reports/orchard.pdf?cycle_id=`, `GET /api/v1/reports/orchards.pdf`
  - Streams A4 (`12mm` margins) `application/pdf` generated via `pdfkit` for English (`?lang=en`, default), with right-aligned money columns, page-numbered footer, generation date, optional `?labels=` dictionary overrides, `?download=1`, and writes a `GENERATE_REPORT_PDF` audit row. When `?lang=mr`, returns HTTP `409 PDF_NOT_AVAILABLE_IN_LANGUAGE` with `error.fields.print_url` and `error.fields.print_html_url` rather than shipping broken PDFKit Devanagari glyph ordering. Supports verified `?share_token=` scoped to the exact PDF path.
- `GET /api/v1/reports/cycle/:id/print`, `GET /api/v1/reports/partner/:id/print`, `GET /api/v1/reports/worker/:id/print`, `GET /api/v1/reports/receivables/print`, `GET /api/v1/reports/orchard/print?cycle_id=`, `GET /api/v1/reports/orchards/print`
  - Serves standalone A4 print-ready HTML (`text/html; charset=utf-8`) for browser Print → Save as PDF with native Devanagari script shaping (`?lang=mr` default or `?lang=en`), optional `?labels=` / `?from=` / `?to=`, and verified `?share_token=` support.
- `GET /api/v1/reports/settlement-receipt/:partnershipId/pdf` & `GET /api/v1/reports/settlement-receipt/:partnershipId/print` (`report.read | partnership.read`, optional `?settlement_id=&lang=en|mr`)
  - Generates a one-page Settlement Receipt (English PDF via `pdfkit` or Marathi/English print HTML) containing farmer & partner names, amount in figures and Indian words, period covered, attestation state, and both signature blocks.
- `POST /api/v1/reports/share-link` (`report.read | cycle.read | partnership.read | worker.read | sale.read`)
  - Supports `type`: `cycle | partner | worker | receivables | orchard` and `lang`: `en | mr`. Generates a 7-day path-locked `share_token` URL pointing to `.pdf` for `lang=en` and `/print` HTML for `lang=mr` for sharing via WhatsApp (`wa.me`).

## Farm Settings & Export

- `GET /api/v1/farms/current` (`farm.manage`) & `PATCH /api/v1/farms/current` (`settings.manage`)
  - Read or update farm metadata and `settings` (`day_hours`, `overtime_multiplier`, `labour_advance_limit_paise`, `transport_as_deduction`, `worker_self_mark`, `mandi_transport_paise_per_qtl_km`, `road_distance_factor`, `orchard_year_start_month`, `expense_approval_threshold_paise`).
- `GET /api/v1/farms/current/period-locks` (`authenticated`), `POST /api/v1/farms/current/period-locks` (`owner`), & `POST /api/v1/farms/current/period-locks/:id/unlock` (`owner`)
  - List, create (month/season/year), or unlock period locks. Dated entries on or before an active lock date fail with `409 PERIOD_LOCKED`. Unlocking requires a reason and writes an `UNLOCK_PERIOD` audit row.
- `GET /api/v1/farms/current/year-end-closings` (`owner`), `POST /api/v1/farms/current/year-end-close` (`owner`), `GET /api/v1/cycles/:id/year-end-closings` (`cycle.read`), & `POST /api/v1/cycles/:id/year-end-close` (`owner`)
  - Close a crop year, lock the closed year via `period_locks`, and carry forward open partner balances into the next year as explicit `opening_balance` entries.
- `GET /api/v1/expenses/check-duplicate?cycle_id=&category_id=&amount_paise=&expense_date=` (`expense.read`)
  - Non-blocking warning check for matching non-void expenses with the same cycle, category, date, and amount. `POST /api/v1/expenses` also returns `duplicate_warning` when matched.
- `POST /api/v1/expenses/import/preview` & `POST /api/v1/expenses/import/commit` (`expense.write`)
  - Validate and atomically import expenses from CSV columns `date,category,amount,paid_by,note`; rejects the entire file if any row fails validation or hits a locked period.
- `POST /api/v1/expenses/preview-area-split` (`expense.write`) & `POST /api/v1/expenses/shared-area` (`expense.write`)
  - Preview and atomically post a shared expense allocated proportionally by normalized plot area using exact integer-paise largest-remainder rounding.
- `POST /api/v1/expenses/:id/confirm` & `POST /api/v1/expenses/:id/reject` (`authenticated`, other party only)
  - Second-party confirmation/rejection for high-value expenses above `expense_approval_threshold_paise` (default `1000000` paise / Rs 10,000), held as `status: "pending"` and excluded from balances until confirmed.
- `POST /api/v1/expenses/:id/reverse` (`expense.write`), `POST /api/v1/sales/:id/reverse` & `POST /api/v1/revenue/:id/reverse` (`sale.write`), `POST /api/v1/payments/:id/reverse` (`payment.write`)
  - Creates an equal-and-opposite entry linked via `reversal_of` and marks the original `status: "reversed"` (and reverses linked partner ledger lines cleanly). Editing posted entries is blocked with `409 POSTED_ENTRY_IMMUTABLE`.
- `POST /api/v1/partnerships/:id/opening-balance` (`owner`)
  - One-time carried-forward opening balance entry with direction and note (`409 OPENING_BALANCE_ALREADY_SET` on repeat).
- `GET /api/v1/partnerships/advances`, `GET /api/v1/partnerships/:id/advances` (`partnership.read`), `POST /api/v1/partnerships/:id/advances` (`owner`), & `POST /api/v1/partnerships/advances/:advanceId/reverse` (`owner`)
  - Dedicated partner advance & repayment tracking excluded from crop costs (`expenses`), surfaced separately as `advance_outstanding_paise`.
- `GET /api/v1/workers/:id/rates` (`worker.read | attendance.read`) & `POST /api/v1/workers/:id/rates` (`worker.write`)
  - Dated worker wage rate history (`effective_from`), resolved by attendance `work_date` rather than current rate.
- `GET /api/v1/farms/current/export?format=json|csv` (`owner` only)
  - Streams a PKZIP archive (`application/zip`) containing `expenses`, `sales`, `attendance`, `worker_payments`, `ledger_entries`, `sprays`, and `cycles` scoped to the caller's farm in JSON or CSV format, and records an `EXPORT_FARM_DATA` audit row with per-collection record counts.
- `GET /api/v1/farms/current/credit-profile` & `/api/v1/farms/current/credit-profile.pdf` (`owner` only)
  - Deterministic 6-factor (`verified_income`, `settlement_discipline`, `cost_stability`, `record_completeness`, `receivables_health`, `operating_history`) indicative farm record profile (`0-100` with bands `Building`, `Developing`, `Strong`, `Well documented`) guarded on `>= 1` closed cycle AND `>= 90` days since the first record (`insufficient_history` otherwise). Includes mandatory non-lending disclaimer in `en`/`mr`/`hi`, supports `?format=pdf&lang=en|mr|hi` one-page lender download, and records `GENERATE_CREDIT_PROFILE` in the audit log.

## Offline Sync & Notifications

- All `POST` create endpoints (`expenses`, `revenue`, `revenue/:id/receipts`, `attendance`, `payments`, `plots`, `cycles`, `requests`) accept `client_uuid` and return `200` with the existing record (instead of `201`) on duplicate retries.
- `GET /api/v1/sync/state?since=` (`authenticated`)
  - Returns `{ server_time, since, counts: { cycles, expenses, sales, attendance, worker_payments, partnerships, requests, notifications }, total_changed }` scoped to the actor's farm and role.
- `GET /api/v1/notifications?page=1&limit=30&unread_only=false` (`authenticated`)
  - Lists in-app notifications (`{ items, unread_count }`) including WhatsApp delivery status (`whatsapp_provider`, `whatsapp_template`, `whatsapp_status`, `whatsapp_message_id`, `whatsapp_attempts`) dispatched asynchronously with 2 retries (`settlement_ready`, `wage_paid`, `monthly_summary`) via Gupshup or MSG91 when `WHATSAPP_PROVIDER` and `WHATSAPP_API_KEY` are configured (or skipped cleanly when absent).
- `POST /api/v1/notifications/:id/read` & `POST /api/v1/notifications/read-all` (`authenticated`)
  - Marks a single notification or all unread notifications as read and returns the updated `unread_count`.
- `GET /api/v1/notifications/push/status` (`authenticated`)
  - Returns VAPID public key availability, reminder toggle (`push_reminders_enabled`), `consecutive_ignored_count`, `paused_for_inactivity`, and the caller's saved push subscriptions (`endpoint`, `keys`, `user_agent`, `created_at`).
- `POST /api/v1/notifications/push/subscribe` & `POST /api/v1/notifications/push/unsubscribe` (`authenticated`)
  - Save or remove a browser Web Push subscription for the caller (`{ endpoint, keys: { p256dh, auth } }`).
- `PATCH /api/v1/notifications/push/preferences` & `POST /api/v1/notifications/push/interaction` (`authenticated`)
  - Toggle daily expense reminder pushes (`{ enabled }`) or record a user interaction (resetting the 3-day inactivity pause counter).
- `POST /api/v1/notifications/push/test` (`authenticated`)
  - Sends an immediate Web Push test notification to the caller's subscribed device(s) in their configured language.

## Uploads, Jobs & Health Probes

- `POST /api/v1/uploads` (`authenticated`)
  - Uploads a bill, receipt, or crop photo (`multipart/form-data` `file` or JSON `{ data_url, kind }`) to the configured `UPLOAD_DRIVER` (`local` or `s3`-compatible R2/B2/S3) and returns `{ url, key, driver, content_type, size_bytes }`. Returns relative `/api/v1/uploads/<farmId>/<kind>/<filename>` when `UPLOAD_PUBLIC_BASE_URL` is empty, or an absolute URL when `UPLOAD_PUBLIC_BASE_URL` / S3 is configured (never a local filesystem path).
- `POST /api/v1/jobs/run/:job` (`x-job-secret: <JOB_SECRET>` or `Authorization: Bearer <JOB_SECRET>`)
  - Enqueues a background maintenance job (`mandi-sync`, `mandi-retention`, `expire-requests`, `overdue-receivables`, `monthly-summary`, `daily-expense-reminder`, `balance-assert`, `anomaly-scan`, `forecast-refresh`) with an atomic MongoDB lock and returns `202` `{ run_id, job, accepted_at }` immediately. Concurrent runs of the same job return `409 JOB_ALREADY_RUNNING` with the active `run_id`; locks older than 30 minutes automatically expire (`status: "failed"`, `error: "stale lock expired"`).
- `GET /api/v1/jobs/runs/:id` & `GET /api/v1/jobs/runs?limit=20` (`x-job-secret` or `Authorization: Bearer`)
  - Returns job run status (`queued | running | succeeded | failed`), timestamps (`accepted_at`, `started_at`, `finished_at`, `duration_ms`), and `summary` or `error`.
- `npm run storage:check`
  - Verifies the configured storage driver (`local` or `s3`) by uploading a tiny JPEG, issuing `HEAD` and `GET` checks against the returned URL, verifying byte equality, and deleting the probe object. Prints provider error bodies verbatim on failure.
- `GET /health` & `GET /api/v1/health` (Public)
  - Liveness probe returning `200` `{ status: "ok", db, version, uptime }`.
- `GET /health/ready` & `GET /api/v1/health/ready` (Public)
  - Readiness probe pinging MongoDB; returns `200` `{ status: "ready", db: "connected", version, uptime }` when reachable or `503 SERVICE_UNAVAILABLE` when MongoDB is unreachable.
- `GET /health/market` & `GET /api/v1/health/market` (Public)
  - Meant for an external uptime monitor; checks MongoDB (`MandiPrice` / `MarketSyncRun`) with no network calls using `Asia/Kolkata` today, returning `200` `{ status: "ok", latest_arrival_date, hours_since_sync, rows_last_24h }` when dated today or yesterday in IST, `503` `{ status: "stale", latest_arrival_date, days_old }` when 2+ days old, or `503` `{ status: "never_synced" }` when empty.
- `GET /api/v1/brand/logo.png` (Public)
  - Serves the `512 × 512` brand PNG (`image/png`) with `Cache-Control: public, max-age=31536000, immutable`.

## Security, Invites, Sessions & Audit Extensions (Part 3)

- `POST /api/v1/auth/accept-invite` (Public, `loginLimiter`)
  - Body `{ phone, invite_code, pin, farmSlug?, remember_me? }`: lets an invited partner set their own strong PIN on first login using the one-time invite code without the owner ever knowing their PIN.
- `GET /api/v1/auth/sessions` (`authenticated`)
  - Returns `{ sessions, login_history }` listing active devices (`id`, `device_label`, `ip`, `last_active_at`, `expires_at`, `is_current`) and the last 5 logins (`method`, `device_label`, `ip`, `at`).
- `DELETE /api/v1/auth/sessions/:sessionId` (`authenticated`)
  - Revokes a single device session immediately (`REVOKE_DEVICE_SESSION` audit row).
- `POST /api/v1/auth/logout-all` (`authenticated`)
  - Force-logs out everywhere by revoking all active `AuthSession` records and clearing refresh tokens (`FORCE_LOGOUT_ALL` audit row).
- `GET /api/v1/auth/permissions` (`authenticated`)
  - Returns `{ capabilities, roles }` from the authoritative server role capability matrix.
- `POST /api/v1/partnerships/:id/settlement/confirm/options` & `POST /api/v1/partnerships/:id/settlement/confirm` (`authenticated`, `webAuthnLimiter`)
  - Settlement confirmation requires a WebAuthn assertion belonging to the confirming partner (`WEBAUTHN_CREDENTIAL_REQUIRED` / `WEBAUTHN_ASSERTION_REQUIRED` on session-only attempts); records `partner_attested_method` (`'webauthn' | 'otp' | 'session'`) and prints attestation methods on statement and receipt PDFs.
- `POST /api/v1/admin/impersonate/:userId` (`superadmin`)
  - Requires `{ reason }` (>= 5 chars) and issues a 30-minute auto-expiring impersonation token (`impersonation_expires_at`).
- `GET /api/v1/farms/current/audit` & `GET /api/v1/farms/current/audit/export?date_from=&date_to=` (`audit.read`)
  - Owner farm-scoped audit viewer (filters: `user_id`/`actor`, `action`, `entity`, `date_from`, `date_to`) and formula-safe CSV audit export (`EXPORT_AUDIT_LOG` audit row).
- `GET /api/v1/admin/audit` & `GET /api/v1/admin/audit/export?date_from=&date_to=` (`superadmin`)
  - Cross-farm audit viewer and formula-safe CSV audit export (`EXPORT_AUDIT_LOG` audit row).
- `DELETE /api/v1/cycles/:id` (`owner`)
  - Archives an unused crop cycle (`VOID_CYCLE` audit row); refuses cycles with active transactions (`409 CYCLE_HAS_TRANSACTIONS`).

## Reporting, Verification & Multi-Format Exports (Part 4)

- `GET /api/v1/verify/:hash` & `GET /api/v1/reports/verify/:hash` (Public)
  - Verifies a Partner Ledger statement head hash against the full stored hash chain (`verifyPartnerLedgerChain`) without exposing financial line items; returns `{ verified, status, head_hash, entry_count, verified_count, farm_name, crop_name, partner_name, settlement_status, attested_at, verified_at }`. QR codes rendered on partner statements link directly to `/verify/:hash`.
- `GET /api/v1/reports/bank-income?crop_year=` (`report.read` / `cycle.read`), `/bank-income.pdf?crop_year=&lang=en`, `/bank-income/print?crop_year=&lang=en|mr|hi`, and cycle-scoped 1-page B&W routes `/bank-income/:cycleId`, `/bank-income/:cycleId/pdf?lang=en|mr|hi`, `/bank-income/:cycleId/print?lang=en|mr|hi`
  - Formal institutional agricultural income statement per cycle/crop year with farm location, farmer name/phone, period covered, plot, crop, area in acres & hectares, gross revenue, itemised costs by category, net profit, attestation state, estimated harvest + basis line, credit-readiness band + disclaimer, QR verification head hash, and support contact (`nikhil030304@gmail.com, +91 8010661603`).
- `GET /api/v1/reports/insurance-claim?cycle_id=&damage_description=&damage_date=&expected_yield_kg=&expected_revenue_paise=` (`report.read` / `cycle.read`), `/insurance-claim.pdf`, `/insurance-claim/print`, and `/insurance-claim/:cycleId/pdf?lang=en|mr|hi`, `/insurance-claim/:cycleId/print?lang=en|mr|hi`
  - 1-page crop loss / insurance claim schedule with sowing date, area in acres & hectares, persisted `CropCycle.damage_description` (or override), costs incurred to date by category, expected vs. realised revenue, estimated harvest + basis line, QR verification head hash, and support contact.
- `GET /api/v1/reports/season-comparison?plot_id=&crop_name=&year_a=&year_b=` (`report.read` / `cycle.read`), `/season-comparison.pdf`, `/season-comparison/print`
  - Compares two crop years for the same plot & crop across yield, operating cost, revenue, net profit, and cost/kg with variance deltas and an executive summary sentence (EN/MR).
- `GET /api/v1/reports/bulk-cycles.pdf?lang=en` & `GET /api/v1/reports/bulk-cycles/print?lang=en|mr` (`report.read` / `cycle.read`)
  - Combines every accessible crop cycle into one multi-page PDF / print document preceded by a Table of Contents with page numbers.
- `GET /api/v1/farms/current/export?format=json|csv|xlsx` (`owner`)
  - `json` and `csv` ZIP archives now include `audit.json` alongside expenses, sales, attendance, worker payments, ledger entries, sprays, and cycles. `xlsx` returns a multi-sheet OOXML workbook (`expenses`, `sales`, `attendance`, `worker_payments`, `ledger_entries`, `sprays`, `cycles`, `audit`).

## Performance & Operations Extensions (Part 6)

- `POST /api/v1/auth/users/:id/erase` (`authenticated` owner/superadmin/self-non-owner)
  - Body: `{ confirm: 'DELETE', reason? }`. Erases user PII (`name`, `phone`, `village`, sessions, WebAuthn credentials, push subscriptions, login history, notifications, saved places) while preserving immutable financial ledger history, and logs a `USER_DATA_DELETED` audit row.
- `GET /api/v1/notifications/preferences` & `PATCH /api/v1/notifications/preferences` (`authenticated`)
  - Reads and updates per-channel (`in_app`, `push`, `whatsapp_share`) and per-event (`partner_requests`, `settlements`, `daily_reminder`, `overdue_receivables`, `mandi_alerts`) notification settings.
- `GET /api/v1/farms/current/operations/jobs` & `GET /api/v1/jobs/status` (`owner | superadmin`)
  - Returns last status, run timestamps, duration (`duration_ms`), summary, and errors across all nine `SUPPORTED_JOBS`.
- `GET /api/v1/farms/current/operations/health` (`owner | superadmin`)
  - Returns MongoDB connectivity & ping latency (`db_latency_ms`), server uptime, version, all 7 job status summaries, 30-day rotating log retention stats, and recent errors.
- Reference data endpoints (`/api/v1/crops/master`, `/api/v1/partnerships/template`, `/api/v1/market/commodities`, `/api/v1/market/commodities-master`, `/api/v1/market/districts`) include `Cache-Control: private, max-age=1800`.

## Research Instrumentation (Part 7)

- `GET /api/v1/farms/current/research-export` (`owner | superadmin`)
  - Exports an anonymised JSON dataset (`cycles`, `expenses`, `sales`, `attendance`, `worker_payments`, `operations_log`) with all names, phones, buyer names, vehicle numbers, notes, IPs, and user agents removed and identifiers replaced with salted SHA-256 hashes; logs `RESEARCH_EXPORT` in `audit_logs`.
- `POST /api/v1/uploads` & `GET /api/v1/uploads/:farmId/:kind/:filename` (`authenticated`)
  - Uploads bill/receipt/crop photos (`multipart` or `data_url`) and serves them only to users of the owning farm (cross-farm requests return HTTP `404`).
- `POST /api/v1/expenses/:id/photo` (`expense.write`)
- `POST /api/v1/expenses/:id/anomaly/dismiss` (`owner | superadmin`)
  - Dismisses an active statistical anomaly flag on an expense with `{ reason }` (`DISMISS_EXPENSE_ANOMALY` audit row). Dismissed expenses are never flagged again by `anomaly-scan`.
- `GET /api/v1/expenses` & `GET /api/v1/expenses/:id` include any persisted `anomaly` (`status: 'active'`) without on-request computation, and `GET /api/v1/dashboard` returns `attention.unusual_expenses_count`.
- `GET /api/v1/market/forecast?commodity=&market=` (`authenticated`)
  - Reads persisted 7-day `price_forecasts` and history depth (`days_of_history`, `confidence`). Returns `status: "insufficient_data"` with an empty forecast list when fewer than 60 distinct arrival dates exist.
- `POST /api/v1/assistant/query` (`owner | partner`, 20 req/hr/user, always enabled even when `ASSISTANT_API_KEY` is unset)
  - Built-in zero-key rule engine matching intents in `en`, `mr`, and `hi` (partner balance, cycle profit, expenses today/this week, mandi price, receivables, plots count, workers/attendance today, plan usage, yield estimate, credit profile), calling one farm-scoped read function and returning an instant single-sentence localized reply (or fallback `"I can answer these:"` with 6 suggested questions when `ASSISTANT_API_KEY` is unset, or `mode: "forward_llm"` when `ASSISTANT_API_KEY` is configured).
- `POST /api/v1/assistant/ask` (`owner | partner`, 20 req/hr/user, always enabled even when `ASSISTANT_API_KEY` is empty)
  - Evaluates the built-in rule engine first (`rule_matched`, zero LLM call); forwards unmatched free-text questions to the optional configured LLM (`ASSISTANT_PROVIDER`: `openai | anthropic | gemini`, `ASSISTANT_API_KEY`) using 15 farm-scoped tools (13 read-only + confirmation-only `addExpense` / `recordSale` draft proposals), or returns the `"I can answer these:"` fallback stream when `ASSISTANT_API_KEY` is empty. Logs `ASSISTANT_ASK` audit rows without storing full answers.
- Harvest Yield Estimates (`yield-refresh` job in `SUPPORTED_JOBS`, plus recomputation on cycle creation, area update, cycle close, plot area update, and reference yield save):
  - `GET /api/v1/cycles/:id` and `GET /api/v1/reports/bank-income` (`/bank-income.pdf`, `/bank-income/print`) read persisted `yield_estimates` (`source`: `'own_history' | 'reference_table'`, `±15%` range in `kg` and `qtl`, and localized `basis_line`) without recomputing on GET requests; returns `status: "insufficient_data"` when area or reference/history data is unavailable.
  - `GET /api/v1/farms/current` and `PATCH /api/v1/farms/current` expose and update `settings.reference_yields` alongside merged Maharashtra default `reference_yield_rows` (`tomato`, `onion`, `soybean`, `sugarcane`, `mango`, `pomegranate`).
- Full Zod schema-derived endpoint & payload catalog: see [docs/api.generated.md](./api.generated.md) (`npm run docs:api`).

