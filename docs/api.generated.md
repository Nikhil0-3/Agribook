# AgriBook v2.0 — Generated API & Zod Schema Reference

> **Auto-generated** from `server/src/index.ts`, `server/src/routes/*.ts`, and `server/src/services/*.ts` Zod definitions via `npm run docs:api`. Do not edit by hand.

Total mounted endpoints documented: **265**

## Endpoint Index

| Method | Path | Auth / Capability | Zod Schema(s) |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | public | — |
| `GET` | `/api/v1/health/ready` | public | — |
| `GET` | `/api/v1/brand/logo.png` | public | — |
| `POST` | `/api/v1/auth/otp/request` | public | `otpRequestSchema` |
| `POST` | `/api/v1/auth/otp/verify` | public | `otpVerifySchema` |
| `POST` | `/api/v1/auth/accept-invite` | public | `acceptInviteSchema` |
| `POST` | `/api/v1/auth/login` | public | `loginSchema` |
| `GET` | `/api/v1/auth/webauthn/credentials` | authenticated | — |
| `POST` | `/api/v1/auth/webauthn/register/options` | authenticated | — |
| `POST` | `/api/v1/auth/webauthn/register/verify` | authenticated | `webAuthnRegisterVerifySchema` |
| `DELETE` | `/api/v1/auth/webauthn/credentials/:id` | authenticated | — |
| `POST` | `/api/v1/auth/webauthn/login/options` | public | `webAuthnLoginOptionsSchema` |
| `POST` | `/api/v1/auth/webauthn/login/verify` | public | `webAuthnLoginVerifySchema` |
| `POST` | `/api/v1/auth/webauthn/failure-log` | public | `webAuthnFailureLogSchema` |
| `POST` | `/api/v1/auth/refresh` | public | `refreshSchema` |
| `POST` | `/api/v1/auth/logout` | authenticated | — |
| `POST` | `/api/v1/auth/logout-all` | authenticated | — |
| `GET` | `/api/v1/auth/sessions` | authenticated | — |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | authenticated | — |
| `GET` | `/api/v1/auth/permissions` | authenticated | — |
| `POST` | `/api/v1/auth/set-pin` | authenticated | `setPinSchema` |
| `GET` | `/api/v1/auth/me` | authenticated | — |
| `PATCH` | `/api/v1/auth/me` | authenticated | `patchSelfProfileSchema` |
| `POST` | `/api/v1/auth/users` | capability('user.manage') | `createUserSchema` |
| `GET` | `/api/v1/auth/users` | capability('user.manage') | — |
| `PATCH` | `/api/v1/auth/users/:id` | capability('user.manage') | `patchUserSchema` |
| `POST` | `/api/v1/auth/users/:id/reset-pin` | authenticated | `resetPinSchema` |
| `POST` | `/api/v1/auth/users/:id/erase` | authenticated | `eraseConfirmSchema` |
| `DELETE` | `/api/v1/auth/users/:id` | capability('user.manage') | `voidBodySchema` |
| `GET` | `/api/v1/plots` | capability('cycle.read') | — |
| `POST` | `/api/v1/plots` | capability('cycle.write') | `createPlotSchema` |
| `GET` | `/api/v1/plots/:id/cycles` | capability('cycle.read') | — |
| `POST` | `/api/v1/plots/:id/cycles` | capability('cycle.write') | `createPlotCycleSchema` |
| `GET` | `/api/v1/plots/:id` | capability('cycle.read') | — |
| `PATCH` | `/api/v1/plots/:id` | capability('cycle.write') | — |
| `PUT` | `/api/v1/plots/:id` | capability('cycle.write') | — |
| `DELETE` | `/api/v1/plots/:id` | capability('cycle.close') | `voidBodySchema` |
| `GET` | `/api/v1/cycles` | capability('cycle.read') | — |
| `POST` | `/api/v1/cycles` | capability('cycle.write') | `createCycleSchema` |
| `GET` | `/api/v1/cycles/seasons` | capability('cycle.read') | — |
| `GET` | `/api/v1/cycles/:id` | capability('cycle.read') | — |
| `PATCH` | `/api/v1/cycles/:id` | capability('cycle.write') | `updateCycleSchema` |
| `POST` | `/api/v1/cycles/:id/harvest` | capability('cycle.write') | — |
| `POST` | `/api/v1/cycles/:id/close` | capability('cycle.close') | — |
| `DELETE` | `/api/v1/cycles/:id` | roles('owner') | — |
| `GET` | `/api/v1/cycles/:id/partners` | capability('partnership.read') | — |
| `POST` | `/api/v1/cycles/:id/partners` | capability('partnership.write') | `addPartnerSchema` |
| `GET` | `/api/v1/cycles/:id/years` | capability('cycle.read') | — |
| `GET` | `/api/v1/cycles/:id/orchard-summary` | capability('cycle.read') | — |
| `GET` | `/api/v1/cycles/:id/ledger` | capability('partnership.read') | — |
| `GET` | `/api/v1/cycles/:id/year-end-closings` | capability('cycle.read') | — |
| `POST` | `/api/v1/cycles/:id/year-end-close` | roles('owner') | `closeCropYearBodySchema` |
| `GET` | `/api/v1/partnerships/template` | capability('partnership.read') | — |
| `GET` | `/api/v1/partnerships/mine` | capability('partnership.read') | — |
| `GET` | `/api/v1/partnerships/partners` | capability('partnership.write') | — |
| `POST` | `/api/v1/partnerships/partners/:userId/invite-device` | capability('partnership.write') | — |
| `GET` | `/api/v1/partnerships/advances` | capability('partnership.read') | — |
| `POST` | `/api/v1/partnerships/advances/:advanceId/reverse` | roles('owner') | `reverseAdvanceSchema` |
| `GET` | `/api/v1/partnerships/:id` | capability('partnership.read') | — |
| `PATCH` | `/api/v1/partnerships/:id` | capability('partnership.write') | `patchPartnershipSchema` |
| `GET` | `/api/v1/partnerships/:id/rules` | capability('partnership.read') | — |
| `PUT` | `/api/v1/partnerships/:id/rules` | capability('partnership.write') | `putRulesSchema` |
| `GET` | `/api/v1/partnerships/:id/fairness` | capability('partnership.read') | — |
| `POST` | `/api/v1/partnerships/:id/close` | capability('partnership.settle') | `closePartnershipSchema` |
| `GET` | `/api/v1/partnerships/:id/ledger` | capability('partnership.read') | — |
| `POST` | `/api/v1/partnerships/:id/ledger` | capability('partnership.write') | `manualLedgerSchema` |
| `POST` | `/api/v1/partnerships/:id/settle` | capability('partnership.settle') | `settleSchema` |
| `POST` | `/api/v1/partnerships/:id/settlement/confirm/options` | capability('partnership.read') | — |
| `POST` | `/api/v1/partnerships/:id/settlement/confirm` | capability('partnership.read') | `confirmSettlementSchema` |
| `POST` | `/api/v1/partnerships/:id/settlement/dispute` | capability('partnership.read') | `disputeSettlementSchema` |
| `GET` | `/api/v1/partnerships/:id/verify-integrity` | capability('partnership.read') | — |
| `POST` | `/api/v1/partnerships/:id/opening-balance` | roles('owner') | `openingBalanceSchema` |
| `GET` | `/api/v1/partnerships/:id/advances` | capability('partnership.read') | — |
| `POST` | `/api/v1/partnerships/:id/advances` | roles('owner') | `partnerAdvanceSchema` |
| `GET` | `/api/v1/farms/current` | capability('farm.manage') | — |
| `PATCH` | `/api/v1/farms/current` | capability('settings.manage') | `updateFarmSchema` |
| `GET` | `/api/v1/farms/current/export` | roles('owner') | `exportQuerySchema` |
| `GET` | `/api/v1/farms/current/period-locks` | authenticated | — |
| `POST` | `/api/v1/farms/current/period-locks` | roles('owner') | `createLockSchema` |
| `POST` | `/api/v1/farms/current/period-locks/:id/unlock` | roles('owner') | `unlockLockSchema` |
| `GET` | `/api/v1/farms/current/audit` | capability('audit.read') | — |
| `GET` | `/api/v1/farms/current/audit/export` | capability('audit.read') | — |
| `GET` | `/api/v1/farms/current/year-end-closings` | roles('owner') | — |
| `POST` | `/api/v1/farms/current/year-end-close` | roles('owner') | `yearEndCloseSchema` |
| `GET` | `/api/v1/farms/current/research-export` | roles('owner', 'superadmin') | — |
| `GET` | `/api/v1/farms/current/operations/jobs` | roles('owner', 'superadmin') | — |
| `GET` | `/api/v1/farms/current/operations/health` | roles('owner', 'superadmin') | — |
| `GET` | `/api/v1/crops/master` | capability('cycle.read') | — |
| `GET` | `/api/v1/crops` | capability('cycle.read') | — |
| `POST` | `/api/v1/crops` | capability('cycle.write') | `createCycleSchema` |
| `GET` | `/api/v1/crops/:id` | capability('cycle.read') | — |
| `PUT` | `/api/v1/crops/:id` | capability('cycle.write') | `updateCycleSchema` |
| `GET` | `/api/v1/workers` | capability('worker.read') | — |
| `POST` | `/api/v1/workers` | capability('worker.write') | `createWorkerSchema` |
| `GET` | `/api/v1/workers/summary` | capability('worker.read') | — |
| `GET` | `/api/v1/workers/me/active-cycles` | roles('worker') | — |
| `POST` | `/api/v1/workers/me/self-mark` | roles('worker') | `selfMarkSchema` |
| `POST` | `/api/v1/workers/me/query` | roles('worker') | `dayQuerySchema` |
| `GET` | `/api/v1/workers/:id/ledger` | public | — |
| `GET` | `/api/v1/workers/:id/statement` | public | — |
| `GET` | `/api/v1/workers/:id/rates` | public | — |
| `POST` | `/api/v1/workers/:id/rates` | capability('worker.write') | `addWorkerRateSchema` |
| `GET` | `/api/v1/workers/:id` | capability('worker.read') | — |
| `PATCH` | `/api/v1/workers/:id` | capability('worker.write') | — |
| `PUT` | `/api/v1/workers/:id` | capability('worker.write') | — |
| `DELETE` | `/api/v1/workers/:id` | capability('worker.write') | `voidBodySchema` |
| `GET` | `/api/v1/attendance` | capability('attendance.read') | — |
| `POST` | `/api/v1/attendance` | public | `markAttendanceInputSchema` |
| `POST` | `/api/v1/attendance/bulk` | capability('attendance.write') | `bulkMarkSchema` |
| `POST` | `/api/v1/attendance/approve` | capability('attendance.approve') | `approveSchema` |
| `POST` | `/api/v1/attendance/:id/approve` | capability('attendance.approve') | `approveSchema` |
| `GET` | `/api/v1/attendance/:id` | capability('attendance.read') | — |
| `PATCH` | `/api/v1/attendance/:id` | public | — |
| `PUT` | `/api/v1/attendance/:id` | public | — |
| `POST` | `/api/v1/attendance/:id/void` | public | `voidRequiredSchema` |
| `DELETE` | `/api/v1/attendance/:id` | public | `voidOptionalSchema` |
| `GET` | `/api/v1/expenses` | capability('expense.read') | — |
| `POST` | `/api/v1/expenses` | public | — |
| `GET` | `/api/v1/expenses/check-duplicate` | capability('expense.read') | — |
| `POST` | `/api/v1/expenses/import/preview` | capability('expense.write') | `csvImportSchema` |
| `POST` | `/api/v1/expenses/import/commit` | capability('expense.write') | `csvImportSchema` |
| `POST` | `/api/v1/expenses/preview-area-split` | public | `areaPreviewSchema` |
| `POST` | `/api/v1/expenses/shared-area` | capability('expense.write') | `sharedAreaCreateSchema` |
| `GET` | `/api/v1/expenses/:id` | capability('expense.read') | — |
| `PATCH` | `/api/v1/expenses/:id` | public | — |
| `PUT` | `/api/v1/expenses/:id` | public | — |
| `POST` | `/api/v1/expenses/:id/void` | public | `voidRequiredSchema` |
| `DELETE` | `/api/v1/expenses/:id` | public | `voidOptionalSchema` |
| `POST` | `/api/v1/expenses/:id/reverse` | capability('expense.write') | `reverseSchema` |
| `POST` | `/api/v1/expenses/:id/confirm` | authenticated | — |
| `POST` | `/api/v1/expenses/:id/reject` | authenticated | `rejectSchema` |
| `POST` | `/api/v1/expenses/:id/conflict-resolve` | public | — |
| `GET` | `/api/v1/payments` | public | — |
| `POST` | `/api/v1/payments` | capability('payment.write') | — |
| `GET` | `/api/v1/payments/:id` | public | — |
| `POST` | `/api/v1/payments/:id/void` | capability('payment.write') | `voidRequiredSchema` |
| `DELETE` | `/api/v1/payments/:id` | capability('payment.write') | `voidOptionalSchema` |
| `POST` | `/api/v1/payments/:id/reverse` | capability('payment.write') | `reversePaymentSchema` |
| `GET` | `/api/v1/worker-payments` | public | — |
| `POST` | `/api/v1/worker-payments` | capability('payment.write') | — |
| `GET` | `/api/v1/worker-payments/:id` | public | — |
| `POST` | `/api/v1/worker-payments/:id/void` | capability('payment.write') | `voidRequiredSchema` |
| `DELETE` | `/api/v1/worker-payments/:id` | capability('payment.write') | `voidOptionalSchema` |
| `POST` | `/api/v1/worker-payments/:id/reverse` | capability('payment.write') | `reversePaymentSchema` |
| `GET` | `/api/v1/dashboard` | public | — |
| `GET` | `/api/v1/revenue` | capability('sale.read') | — |
| `POST` | `/api/v1/revenue` | public | — |
| `GET` | `/api/v1/revenue/:id` | capability('sale.read') | — |
| `PATCH` | `/api/v1/revenue/:id` | public | — |
| `PUT` | `/api/v1/revenue/:id` | public | — |
| `POST` | `/api/v1/revenue/:id/receipts` | public | — |
| `POST` | `/api/v1/revenue/:id/void` | public | `voidRequiredSchema` |
| `DELETE` | `/api/v1/revenue/:id` | public | `voidOptionalSchema` |
| `POST` | `/api/v1/revenue/:id/reverse` | capability('sale.write') | `reverseSaleSchema` |
| `GET` | `/api/v1/sales` | capability('sale.read') | — |
| `POST` | `/api/v1/sales` | public | — |
| `GET` | `/api/v1/sales/:id` | capability('sale.read') | — |
| `PATCH` | `/api/v1/sales/:id` | public | — |
| `PUT` | `/api/v1/sales/:id` | public | — |
| `POST` | `/api/v1/sales/:id/receipts` | public | — |
| `POST` | `/api/v1/sales/:id/void` | public | `voidRequiredSchema` |
| `DELETE` | `/api/v1/sales/:id` | public | `voidOptionalSchema` |
| `POST` | `/api/v1/sales/:id/reverse` | capability('sale.write') | `reverseSaleSchema` |
| `GET` | `/api/v1/receivables` | capability('sale.read') | — |
| `GET` | `/api/v1/reports/verify/:hash` | public | — |
| `GET` | `/api/v1/reports/price-compare` | public | — |
| `GET` | `/api/v1/reports/orchard.pdf` | public | — |
| `GET` | `/api/v1/reports/orchard/print` | public | — |
| `GET` | `/api/v1/reports/orchards.pdf` | public | — |
| `GET` | `/api/v1/reports/orchards/print` | public | — |
| `GET` | `/api/v1/reports/cycle/:id.pdf` | public | — |
| `GET` | `/api/v1/reports/cycle/:id/print` | public | — |
| `GET` | `/api/v1/reports/cycle/:id` | public | — |
| `GET` | `/api/v1/reports/partner/:id.pdf` | public | — |
| `GET` | `/api/v1/reports/partner/:id/print` | public | — |
| `GET` | `/api/v1/reports/partner/:id` | public | — |
| `GET` | `/api/v1/reports/worker/:id.pdf` | public | — |
| `GET` | `/api/v1/reports/worker/:id/print` | public | — |
| `GET` | `/api/v1/reports/worker/:id` | public | — |
| `GET` | `/api/v1/reports/cashflow` | public | — |
| `GET` | `/api/v1/reports/receivables.pdf` | public | — |
| `GET` | `/api/v1/reports/receivables/print` | public | — |
| `GET` | `/api/v1/reports/receivables` | public | — |
| `GET` | `/api/v1/reports/category-spend` | public | — |
| `GET` | `/api/v1/reports/labour-by-employer` | public | — |
| `POST` | `/api/v1/reports/share-link` | public | `shareLinkSchema` |
| `GET` | `/api/v1/reports/settlement-receipt/:partnershipId/pdf` | public | — |
| `GET` | `/api/v1/reports/settlement-receipt/:partnershipId/print` | public | — |
| `GET` | `/api/v1/reports/bank-income.pdf` | public | — |
| `GET` | `/api/v1/reports/bank-income/print` | public | — |
| `GET` | `/api/v1/reports/bank-income` | public | — |
| `GET` | `/api/v1/reports/insurance-claim.pdf` | public | — |
| `GET` | `/api/v1/reports/insurance-claim/print` | public | — |
| `GET` | `/api/v1/reports/insurance-claim` | public | — |
| `GET` | `/api/v1/reports/season-comparison.pdf` | public | — |
| `GET` | `/api/v1/reports/season-comparison/print` | public | — |
| `GET` | `/api/v1/reports/season-comparison` | public | — |
| `GET` | `/api/v1/reports/bulk-cycles.pdf` | public | — |
| `GET` | `/api/v1/reports/bulk-cycles/print` | public | — |
| `GET` | `/api/v1/market/search` | public | — |
| `GET` | `/api/v1/market/commodity/:key` | public | — |
| `GET` | `/api/v1/market/mandis` | public | — |
| `GET` | `/api/v1/market/commodities-master` | public | — |
| `PATCH` | `/api/v1/market/commodities-master/:key` | roles('owner', 'superadmin') | — |
| `GET` | `/api/v1/market/prices` | public | — |
| `GET` | `/api/v1/market/commodities` | public | — |
| `GET` | `/api/v1/market/districts` | public | — |
| `GET` | `/api/v1/market/trend` | public | — |
| `GET` | `/api/v1/market/your-crops` | public | — |
| `GET` | `/api/v1/market/recent` | public | `recentQuerySchema` |
| `GET` | `/api/v1/market/sync-runs` | public | — |
| `POST` | `/api/v1/market/refresh` | roles('owner', 'superadmin') | `refreshBodySchema` |
| `GET` | `/api/v1/market/dashboard` | public | — |
| `GET` | `/api/v1/requests` | roles('owner', 'partner', 'superadmin') | — |
| `POST` | `/api/v1/requests` | roles('partner', 'owner', 'superadmin') | `createChangeRequestBodySchema` |
| `GET` | `/api/v1/requests/:id` | roles('owner', 'partner', 'superadmin') | — |
| `POST` | `/api/v1/requests/:id/approve` | roles('owner', 'superadmin', 'partner') | — |
| `POST` | `/api/v1/requests/:id/reject` | roles('owner', 'superadmin', 'partner') | `rejectBodySchema` |
| `POST` | `/api/v1/requests/:id/withdraw` | roles('partner', 'owner', 'superadmin') | — |
| `GET` | `/api/v1/admin/stats` | public | — |
| `GET` | `/api/v1/admin/farms` | public | — |
| `POST` | `/api/v1/admin/farms` | public | — |
| `GET` | `/api/v1/admin/farms/:id/usage` | public | — |
| `GET` | `/api/v1/admin/farms/:id` | public | — |
| `PATCH` | `/api/v1/admin/farms/:id` | public | — |
| `POST` | `/api/v1/admin/impersonate/:userId` | public | `impersonateBodySchema` |
| `GET` | `/api/v1/admin/users` | public | — |
| `POST` | `/api/v1/admin/users/:id/reset-pin` | public | `adminResetPinSchema` |
| `POST` | `/api/v1/admin/users/:id/reset-password` | public | `adminResetPasswordSchema` |
| `GET` | `/api/v1/admin/audit` | public | — |
| `GET` | `/api/v1/admin/masters` | public | — |
| `POST` | `/api/v1/admin/masters/crops` | public | — |
| `PATCH` | `/api/v1/admin/masters/crops/:id` | public | — |
| `POST` | `/api/v1/admin/masters/categories` | public | — |
| `PATCH` | `/api/v1/admin/masters/categories/:id` | public | — |
| `GET` | `/api/v1/weather/current` | public | — |
| `GET` | `/api/v1/weather/forecast` | public | — |
| `GET` | `/api/v1/weather/advisories` | public | — |
| `GET` | `/api/v1/places/search` | public | — |
| `GET` | `/api/v1/places` | public | — |
| `POST` | `/api/v1/places` | public | `createPlaceSchema` |
| `PATCH` | `/api/v1/places/:id` | public | — |
| `POST` | `/api/v1/places/:id/default` | public | — |
| `DELETE` | `/api/v1/places/:id` | public | — |
| `GET` | `/api/v1/notifications/preferences` | public | — |
| `PATCH` | `/api/v1/notifications/preferences` | public | `notificationPreferencesSchema` |
| `GET` | `/api/v1/notifications/push/status` | public | — |
| `POST` | `/api/v1/notifications/push/subscribe` | public | `subscribePushSchema` |
| `POST` | `/api/v1/notifications/push/unsubscribe` | public | `unsubscribeSchema` |
| `PATCH` | `/api/v1/notifications/push/preferences` | public | `pushPrefsSchema` |
| `POST` | `/api/v1/notifications/push/interaction` | public | — |
| `POST` | `/api/v1/notifications/push/test` | public | — |
| `GET` | `/api/v1/notifications` | public | — |
| `POST` | `/api/v1/notifications/read-all` | public | — |
| `POST` | `/api/v1/notifications/:id/read` | public | — |
| `GET` | `/api/v1/sync/state` | public | — |
| `POST` | `/api/v1/uploads` | public | `base64UploadSchema` |
| `POST` | `/api/v1/jobs/run/:job` | job-secret | — |
| `GET` | `/api/v1/jobs/status` | roles('owner', 'superadmin') | — |
| `GET` | `/api/v1/jobs/runs` | job-secret | — |
| `GET` | `/api/v1/jobs/runs/:id` | job-secret | — |
| `GET` | `/api/v1/sprays` | capability('cycle.read') | — |
| `POST` | `/api/v1/sprays` | public | — |
| `PATCH` | `/api/v1/sprays/:id` | capability('cycle.write') | — |
| `POST` | `/api/v1/sprays/:id/void` | capability('cycle.write') | `voidRequiredSchema` |

## Zod Schema Specifications

### `otpRequestSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `phone` | `string` | Yes | trim, min(4) |
| `farmSlug` | `string` | No | trim |

### `otpVerifySchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `phone` | `string` | Yes | trim, min(4) |
| `code` | `string` | Yes | trim, length(6) |
| `farmSlug` | `string` | No | trim |

### `acceptInviteSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `phone` | `string` | Yes | trim, min(4) |
| `invite_code` | `string` | Yes | trim, min(4) |
| `pin` | `string` | Yes | trim, regex(/^\d{4}$/) |
| `farmSlug` | `string` | No | trim |
| `remember_me` | `boolean` | No | default=true |

### `loginSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `phone` | `string` | Yes | trim, min(4) |
| `pin` | `string` | No | trim, regex(/^\d{4}$/) |
| `password` | `string` | No | min(1) |
| `farmSlug` | `string` | No | trim |
| `remember_me` | `boolean` | No | default=true |

### `webAuthnRegisterVerifySchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `response` | `record` | Yes | — |
| `device_label` | `string` | No | trim, max(120), default='' |

### `webAuthnLoginOptionsSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `credential_id` | `string` | No | trim, min(1) |
| `allowCredentials` | `array` | No | min(1) |
| `refresh_token` | `string` | No | min(1) |

### `webAuthnLoginVerifySchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `response` | `record` | Yes | — |
| `remember_me` | `boolean` | No | — |
| `refresh_token` | `string` | No | min(1) |

### `webAuthnFailureLogSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `credential_id` | `string` | No | trim, max(300) |
| `error_name` | `string` | No | trim, max(120) |
| `reason` | `string` | Yes | trim, min(1), max(500) |
| `stage` | `enum` | No | enum ['registration', 'authentication'] |

### `refreshSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `refresh_token` | `string` | Yes | min(1) |

### `setPinSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `pin` | `string` | Yes | trim, regex(/^\d{4}$/) |

### `patchSelfProfileSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `phone` | `string` | No | trim, min(4) |
| `language` | `enum` | No | enum ['mr', 'hi', 'en'] |

### `createUserSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `name` | `string` | Yes | trim, min(1) |
| `phone` | `string` | Yes | trim, min(4) |
| `pin` | `string` | No | trim, regex(/^\d{4}$/) |
| `birth_year` | `coerce` | No | int, min(1920), max(2020), nullable |
| `role` | `enum` | Yes | enum ['superadmin', 'owner', 'partner', 'worker', 'manager'] |
| `language` | `enum` | No | enum ['mr', 'hi', 'en'], default='mr' |
| `farm_id` | `string` | No | trim, nullable |

### `patchUserSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `name` | `string` | No | trim, min(1) |
| `phone` | `string` | No | trim, min(4) |
| `role` | `enum` | No | enum ['superadmin', 'owner', 'partner', 'worker', 'manager'] |
| `language` | `enum` | No | enum ['mr', 'hi', 'en'] |
| `is_active` | `boolean` | No | — |

### `resetPinSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `pin` | `string` | Yes | trim, regex(/^\d{4}$/) |

### `eraseConfirmSchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `confirm` | `literal` | Yes | literal 'DELETE' |
| `reason` | `string` | No | trim, max(300) |

### `voidBodySchema` (`server/src/routes/auth.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `createPlotSchema` (`server/src/routes/plots.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `name` | `string` | Yes | trim, min(1) |
| `survey_no` | `string` | No | default='' |
| `area` | `coerce` | No | nonnegative, default=0 |
| `area_unit` | `enum` | No | enum ['guntha', 'acre', 'hectare'], default='guntha' |
| `village` | `string` | No | default='' |
| `soil_type` | `string` | No | default='' |
| `ownership` | `enum` | No | enum ['owned', 'leased', 'sharecrop'], default='owned' |
| `lease_rent_paise` | `coerce` | No | int, nonnegative, default=0 |
| `lat` | `coerce` | No | nullable, default=null |
| `lng` | `coerce` | No | nullable, default=null |
| `notes` | `string` | No | default='' |
| `client_uuid` | `string` | No | trim, min(1) |

### `createPlotCycleSchema` (`server/src/routes/plots.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `crop_id` | `string` | No | trim, nullable, default=null |
| `crop_name` | `string` | No | trim |
| `variety` | `string` | No | default='' |
| `mode` | `enum` | No | enum ['batch', 'orchard'] |
| `season_label` | `string` | No | default='' |
| `planting_date` | `string` | No | — |
| `expected_harvest_date` | `string` | No | nullable |
| `area` | `coerce` | No | nonnegative |
| `has_partnership` | `boolean` | No | default=false |
| `notes` | `string` | No | default='' |
| `client_uuid` | `string` | No | trim, min(1) |

### `voidBodySchema` (`server/src/routes/plots.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `createCycleSchema` (`server/src/routes/cycles.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `plot_id` | `string` | Yes | trim, min(1) |
| `crop_id` | `string` | No | trim, nullable, default=null |
| `crop_name` | `string` | No | trim |
| `variety` | `string` | No | default='' |
| `mode` | `enum` | No | enum ['batch', 'orchard'] |
| `season_label` | `string` | No | default='' |
| `planting_date` | `string` | No | — |
| `expected_harvest_date` | `string` | No | nullable |
| `end_date` | `string` | No | nullable |
| `area` | `coerce` | No | nonnegative |
| `status` | `enum` | No | enum ['planned', 'active', 'harvested', 'settled'] |
| `has_partnership` | `boolean` | No | default=false |
| `notes` | `string` | No | default='' |
| `client_uuid` | `string` | No | trim, min(1) |

### `updateCycleSchema` (`server/src/routes/cycles.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `crop_name` | `string` | No | trim, min(1) |
| `variety` | `string` | No | — |
| `mode` | `enum` | No | enum ['batch', 'orchard'] |
| `season_label` | `string` | No | — |
| `planting_date` | `string` | No | — |
| `expected_harvest_date` | `string` | No | nullable |
| `end_date` | `string` | No | nullable |
| `area` | `coerce` | No | nonnegative |
| `status` | `enum` | No | enum ['planned', 'active', 'harvested'] |
| `has_partnership` | `boolean` | No | — |
| `notes` | `string` | No | — |

### `addPartnerSchema` (`server/src/routes/cycles.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `partner_user_id` | `string` | No | trim |
| `new_partner` | `object` | No | — |
| `revenue_share_pct` | `coerce` | Yes | min(0), max(100) |
| `approval_required` | `boolean` | No | default=true |
| `rules` | `array` | No | — |

### `closeCropYearBodySchema` (`server/src/routes/cycles.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `crop_year` | `coerce` | Yes | int, min(2000), max(2100) |
| `next_cycle_id` | `string` | No | trim, nullable, default=null |
| `note` | `string` | No | trim, max(300), default='' |

### `reverseAdvanceSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

### `patchPartnershipSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `revenue_share_pct` | `coerce` | No | min(0), max(100) |
| `approval_required` | `boolean` | No | — |

### `putRulesSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `effective_from` | `string` | Yes | trim, min(1) |
| `reason` | `string` | Yes | trim, min(1) |
| `rules` | `array` | Yes | min(1) |

### `closePartnershipSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `settlement_note` | `string` | No | trim |

### `manualLedgerSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `type` | `enum` | Yes | enum ['cash_advance', 'cash_received', 'capital_in', 'adjustment'] |
| `amount_paise` | `coerce` | Yes | int, positive |
| `entry_date` | `string` | Yes | trim, min(1) |
| `narration` | `string` | No | trim, default='' |
| `direction` | `enum` | No | enum ['debit', 'credit'] |

### `settleSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `amount_paise` | `coerce` | Yes | int, nonnegative |
| `mode` | `enum` | No | enum ['cash', 'upi', 'bank'], default='cash' |
| `date` | `string` | Yes | trim, min(1) |
| `note` | `string` | No | trim, default='' |
| `method` | `string` | No | trim, max(40) |

### `confirmSettlementSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `webauthn_response` | `record` | No | — |
| `method` | `enum` | No | enum ['session', 'webauthn', 'otp'] |

### `disputeSettlementSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(3), max(500) |
| `method` | `string` | No | trim, max(40), default='in_app' |

### `openingBalanceSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `amount_paise` | `coerce` | Yes | int, positive |
| `direction` | `enum` | Yes | enum ['farmer_owes_partner', 'partner_owes_farmer'] |
| `entry_date` | `string` | Yes | trim, min(1) |
| `note` | `string` | Yes | trim, min(1), max(500) |

### `partnerAdvanceSchema` (`server/src/routes/partnerships.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `client_uuid` | `string` | No | trim, min(1) |
| `kind` | `enum` | No | enum ['advance', 'repayment'], default='advance' |
| `amount_paise` | `coerce` | Yes | int, positive |
| `advance_date` | `string` | Yes | trim, min(1) |
| `mode` | `enum` | No | enum ['cash', 'upi', 'bank'], default='cash' |
| `reference` | `string` | No | trim, max(120), default='' |
| `note` | `string` | No | trim, max(500), default='' |

### `updateFarmSchema` (`server/src/routes/farms.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `name` | `string` | No | trim, min(1) |
| `village` | `string` | No | trim |
| `district` | `string` | No | trim |
| `area_unit` | `enum` | No | enum ['guntha', 'acre', 'hectare'] |
| `language` | `enum` | No | enum ['mr', 'hi', 'en'] |
| `settings` | `object` | No | — |

### `exportQuerySchema` (`server/src/routes/farms.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `format` | `enum` | No | enum ['json', 'csv', 'xlsx'], default='json' |

### `createLockSchema` (`server/src/routes/farms.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `scope_type` | `enum` | Yes | enum ['month', 'season', 'year'] |
| `label` | `string` | Yes | trim, min(1), max(80) |
| `lock_date` | `string` | Yes | trim, min(1) |
| `crop_year` | `coerce` | No | int, nullable |
| `note` | `string` | No | trim, max(300), default='' |

### `unlockLockSchema` (`server/src/routes/farms.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(3), max(300) |

### `yearEndCloseSchema` (`server/src/routes/farms.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `crop_year` | `coerce` | Yes | int, min(2000), max(2100) |
| `cycle_id` | `string` | No | trim, nullable, default=null |
| `next_cycle_id` | `string` | No | trim, nullable, default=null |
| `note` | `string` | No | trim, max(300), default='' |

### `createCycleSchema` (`server/src/routes/crops.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `plot_id` | `string` | Yes | trim, min(1) |
| `crop_id` | `string` | No | trim, nullable, default=null |
| `crop_name` | `string` | Yes | trim, min(1) |
| `variety` | `string` | No | default='' |
| `mode` | `enum` | No | enum ['batch', 'orchard'], default='batch' |
| `season_label` | `string` | No | default='' |
| `planting_date` | `string` | No | — |
| `expected_harvest_date` | `string` | No | nullable |
| `end_date` | `string` | No | nullable |
| `area` | `coerce` | No | nonnegative, default=0 |
| `status` | `enum` | No | enum ['planned', 'active', 'harvested', 'settled'], default='active' |
| `has_partnership` | `boolean` | No | default=false |
| `notes` | `string` | No | default='' |

### `updateCycleSchema` (`server/src/routes/crops.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `crop_name` | `string` | No | trim, min(1) |
| `variety` | `string` | No | — |
| `mode` | `enum` | No | enum ['batch', 'orchard'] |
| `season_label` | `string` | No | — |
| `planting_date` | `string` | No | — |
| `expected_harvest_date` | `string` | No | nullable |
| `end_date` | `string` | No | nullable |
| `area` | `coerce` | No | nonnegative |
| `status` | `enum` | No | enum ['planned', 'active', 'harvested', 'settled'] |
| `has_partnership` | `boolean` | No | — |
| `notes` | `string` | No | — |

### `createWorkerSchema` (`server/src/routes/workers.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `name` | `string` | Yes | trim, min(1) |
| `phone` | `string` | Yes | trim, min(4) |
| `pin` | `string` | No | trim, regex(/^\d{4}$/), default='1234' |
| `language` | `enum` | No | enum ['mr', 'hi', 'en'], default='mr' |
| `village` | `string` | No | trim, default='' |
| `wage_type` | `enum` | No | enum ['daily', 'hourly', 'piece'], default='daily' |
| `daily_rate_paise` | `coerce` | No | int, nonnegative, default=0 |
| `hourly_rate_paise` | `coerce` | No | int, nonnegative, default=0 |
| `piece_rate_paise` | `coerce` | No | int, nonnegative, default=0 |
| `joining_date` | `string` | No | nullable |

### `selfMarkSchema` (`server/src/routes/workers.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `cycle_id` | `string` | No | trim |
| `photo_url` | `string` | No | default='' |
| `work_type` | `string` | No | trim, default='' |
| `notes` | `string` | No | trim, default='' |
| `client_uuid` | `string` | No | trim |

### `dayQuerySchema` (`server/src/routes/workers.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `attendance_id` | `string` | Yes | trim, min(1) |
| `work_date` | `string` | Yes | trim, min(1) |
| `message` | `string` | Yes | trim, min(1), max(500) |

### `addWorkerRateSchema` (`server/src/routes/workers.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `effective_from` | `string` | Yes | trim, min(1) |
| `wage_type` | `enum` | Yes | enum ['daily', 'hourly', 'piece'] |
| `daily_rate_paise` | `coerce` | No | int, nonnegative, default=0 |
| `hourly_rate_paise` | `coerce` | No | int, nonnegative, default=0 |
| `piece_rate_paise` | `coerce` | No | int, nonnegative, default=0 |
| `note` | `string` | No | trim, max(300), default='' |

### `voidBodySchema` (`server/src/routes/workers.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `markAttendanceInputSchema` (`server/src/services/attendance.service.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `client_uuid` | `string` | No | trim, min(1) |
| `worker_id` | `string` | Yes | trim, min(1) |
| `cycle_id` | `string` | Yes | trim, min(1) |
| `plot_id` | `string` | No | trim, nullable, default=null |
| `work_date` | `string` | Yes | trim, min(1) |
| `work_type` | `string` | No | default='' |
| `employer_type` | `enum` | No | enum ['farmer', 'partner'], default='farmer' |
| `employer_user_id` | `string` | No | trim, nullable, default=null |
| `day_fraction` | `union` | No | default=1 |
| `start_time` | `string` | No | default='' |
| `end_time` | `string` | No | default='' |
| `break_minutes` | `coerce` | No | int, nonnegative, default=0 |
| `hours_worked` | `coerce` | No | nonnegative, default=0 |
| `wage_type` | `enum` | No | enum ['daily', 'hourly', 'piece'] |
| `pieces` | `coerce` | No | nonnegative, default=0 |
| `overtime_hours` | `coerce` | No | nonnegative, default=0 |
| `status` | `enum` | No | enum ['draft', 'submitted'], default='draft' |
| `notes` | `string` | No | default='' |
| `photo_url` | `string` | No | default='' |

### `bulkMarkSchema` (`server/src/routes/attendance.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `cycle_id` | `string` | Yes | trim, min(1) |
| `work_date` | `string` | Yes | trim, min(1) |
| `rows` | `array` | Yes | min(1) |

### `approveSchema` (`server/src/routes/attendance.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `attendance_ids` | `array` | No | — |
| `paid_by_user_id` | `string` | No | trim |
| `expense_date` | `string` | No | trim |

### `voidRequiredSchema` (`server/src/routes/attendance.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

### `voidOptionalSchema` (`server/src/routes/attendance.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `csvImportSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `cycle_id` | `string` | Yes | trim, min(1) |
| `csv_text` | `string` | Yes | min(1) |

### `areaPreviewSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `amount_paise` | `coerce` | Yes | int, positive |
| `cycle_ids` | `array` | No | — |
| `custom_plots` | `array` | No | — |

### `sharedAreaCreateSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `client_uuid` | `string` | No | trim, min(1) |
| `cycle_ids` | `array` | Yes | min(1) |
| `category_id` | `string` | Yes | trim, min(1) |
| `amount_paise` | `coerce` | Yes | int, positive |
| `expense_date` | `string` | Yes | trim, min(1) |
| `paid_by_user_id` | `string` | No | trim |
| `paid_from` | `enum` | No | enum ['cash', 'bank', 'upi', 'credit'], default='cash' |
| `description` | `string` | No | default='' |
| `vendor_name` | `string` | No | default='' |
| `bill_no` | `string` | No | default='' |
| `payment_ref` | `string` | No | default='' |

### `voidRequiredSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

### `voidOptionalSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `reverseSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |
| `reversal_date` | `string` | No | trim |

### `rejectSchema` (`server/src/routes/expenses.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

### `voidRequiredSchema` (`server/src/routes/payments.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

### `voidOptionalSchema` (`server/src/routes/payments.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `reversePaymentSchema` (`server/src/routes/payments.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |
| `reversal_date` | `string` | No | trim |

### `voidRequiredSchema` (`server/src/routes/revenue.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

### `voidOptionalSchema` (`server/src/routes/revenue.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | No | trim, min(1) |

### `reverseSaleSchema` (`server/src/routes/revenue.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |
| `reversal_date` | `string` | No | trim |

### `shareLinkSchema` (`server/src/routes/reports.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `type` | `enum` | Yes | enum ['cycle', 'partner', 'worker', 'receivables', 'orchard'] |
| `entity_id` | `string` | No | trim |
| `lang` | `enum` | No | enum ['en', 'mr'], default='en' |
| `from` | `string` | No | trim |
| `to` | `string` | No | trim |

### `recentQuerySchema` (`server/src/routes/market.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `commodity` | `string` | Yes | trim, min(1) |
| `market` | `string` | No | trim |
| `days` | `coerce` | No | int, min(1), max(30), default=3 |

### `refreshBodySchema` (`server/src/routes/market.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `mode` | `enum` | No | enum ['live', 'manual'], default='manual' |

### `createChangeRequestBodySchema` (`server/src/services/request.service.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `entity_type` | `enum` | Yes | enum REQUEST_ENTITY_TYPES |
| `entity_id` | `string` | No | trim, nullable, default=null |
| `action` | `enum` | Yes | enum REQUEST_ACTIONS |
| `payload` | `record` | Yes | — |

### `rejectBodySchema` (`server/src/routes/requests.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `note` | `string` | No | trim, default='' |
| `reason` | `string` | No | trim |

### `impersonateBodySchema` (`server/src/routes/admin.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(5), max(500) |

### `adminResetPinSchema` (`server/src/routes/admin.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `pin` | `string` | Yes | trim, regex(/^\d{4}$/) |

### `adminResetPasswordSchema` (`server/src/routes/admin.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `password` | `string` | Yes | min(6) |

### `createPlaceSchema` (`server/src/routes/places.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `label` | `string` | Yes | trim, min(1) |
| `lat` | `coerce` | Yes | min(-90), max(90) |
| `lng` | `coerce` | Yes | min(-180), max(180) |
| `source` | `enum` | No | enum USER_PLACE_SOURCES |
| `accuracy_m` | `coerce` | No | min(0), nullable |
| `is_default` | `boolean` | No | — |

### `notificationPreferencesSchema` (`server/src/routes/notifications.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `channels` | `object` | No | — |
| `events` | `object` | No | — |

### `subscribePushSchema` (`server/src/routes/notifications.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `endpoint` | `string` | Yes | trim, url |
| `keys` | `object` | Yes | — |

### `unsubscribeSchema` (`server/src/routes/notifications.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `endpoint` | `string` | No | trim |

### `pushPrefsSchema` (`server/src/routes/notifications.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `enabled` | `boolean` | Yes | — |

### `base64UploadSchema` (`server/src/routes/uploads.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `data_url` | `string` | Yes | trim, min(1) |
| `kind` | `enum` | No | enum ['bill', 'receipt', 'crop', 'general'], default='general' |

### `voidRequiredSchema` (`server/src/routes/sprays.ts`)

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `reason` | `string` | Yes | trim, min(1) |

