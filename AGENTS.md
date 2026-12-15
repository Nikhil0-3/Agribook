# AgriBook 2.0

Farm accounting for Indian farmers who work with partners and hire labour.
Four apps share one API: farmer (owner), partner, worker, super admin.

## Domain rules - non-negotiable

1. The crop cycle is the accounting unit. Every expense, sale, attendance row and ledger entry belongs to exactly one cycle.
2. Every expense records two facts: who bears it (from split rules) and who paid it. They are different fields and they can differ.
3. Split rules are effective-dated per (partnership, category). Each expense stores the percentages it used. Never recompute history from current rules.
4. Money is stored as integer paise in fields ending `_paise`. Never use floats for money. Format only at the edge.
5. Nothing is deleted. Financial records are voided with a reason, a user and a timestamp; a reversal entry is created where money is involved.
6. A partner's write becomes a change request until the farmer approves it. One table, one workflow, every entity.
7. A worker is a ledger account: earned minus paid equals balance. An advance is a payment made before the work, not a separate concept.
8. Labour cost is an expense with the labour category, so split rules apply to it like any other cost.
9. Partnership is optional per cycle. A cycle without one hides every partner control and behaves as farmer-only.
10. Every document carries farm_id. Scoping is applied once, in a query helper. No route filters by hand.
11. A settled cycle is read-only. Corrections after that are reversals, never edits.
12. Active Pre-Harvest Interval (PHI) spray windows block harvesting (`POST /cycles/:id/harvest`) until `safe_harvest_date`, returning HTTP `409 SPRAY_PHI_BLOCKED` with `fields.safe_harvest_date`. Recording sales (`POST /sales`, `POST /revenue`) of already-harvested produce is allowed during an active PHI window and returns a `phi_warning` naming `safe_harvest_date` (surfaced as a warning banner and toast).
13. Owner marks saved from the Attendance sheet are immediately approved (`status: 'approved'`), creating the corresponding Labour expense and worker balance ledger entry in the same action; worker self-marks and partner submissions enter as `'draft'` until the owner clicks Approve.
14. Partners retain `expense.read` for crop expenses in partnered cycles and `attendance.read`, while worker advances, worker payment rows, and worker wage ledgers/statements are strictly forbidden to the partner role (`403 FORBIDDEN`; `partner` never holds `worker.read`).

## Stack

- Server: Node 20, Express 4, TypeScript (strict), MongoDB with Mongoose 8, Zod, JWT, pino, pdfkit, node-cron, axios
- Client: React 18, Vite, JavaScript (.jsx) with checkJs and JSDoc types, Tailwind 3.4, React Router 6, TanStack Query 5, Zustand, react-hook-form with Zod, Recharts, lucide-react, sonner, i18next
- Tests: Vitest and Supertest against a separate test database
- Deploy: server on Fly or Render, client on Vercel, MongoDB Atlas. Note: on the deployed Render environment `UPLOAD_DRIVER` defaults to `local` (ephemeral container filesystem), so uploaded bill/receipt photos are lost on redeploy until `UPLOAD_DRIVER=s3` (S3/R2/B2) is configured.
- `UPLOAD_PUBLIC_BASE_URL` empty (default): stores relative upload URLs (`/api/v1/uploads/<farmId>/<kind>/<filename>`) resolved client-side against the API base.
- `UPLOAD_PUBLIC_BASE_URL` set (S3/CDN custom origin): stores absolute upload URLs prefixed with `UPLOAD_PUBLIC_BASE_URL` (`<UPLOAD_PUBLIC_BASE_URL>/uploads/<farmId>/<kind>/<filename>`).

## Structure

- Server (TypeScript strict): server/src/config, db/models, services, routes, middleware, jobs, utils, types
- Client (JavaScript .jsx with checkJs and JSDoc types): client/src/api, components/ui, components/domain, features, pages, hooks, lib, locales

## API conventions

- Prefix /api/v1
- Success: { "data": ..., "meta": { "page": 1, "limit": 20, "total": 0 } }
- Error: { "error": { "code": "VALIDATION_FAILED", "message": "...", "fields": {} } }
- Money: fields end in `_paise` and are integers. Dates: "YYYY-MM-DD" in, stored as Date at 00:00 UTC.
- Every create accepts `client_uuid` and returns the same record on retry. Unique index per collection.
- Lists paginate: ?page=1&limit=20, maximum 200.
- Every request body is validated with Zod. Routes stay thin, logic lives in services.
- Every write emits an audit row.

## Code conventions

- TypeScript strict. No `any` without a comment explaining why.
- Named exports; default export only for models.
- One async wrapper handles errors; no try/catch repeated in every route.
- Anything that moves money is a pure function where possible and has a test.

## UI conventions

- Tailwind only. Design tokens live in tailwind.config.ts and globals.css. No inline hex colours.
- Mobile first. Minimum tap target 44px. Base font size 16px on mobile.
- Money is right-aligned with tabular figures and Indian grouping (Rs 1,59,000).
- Every list has an empty state, a loading skeleton and an error state.
- Every destructive action asks for confirmation and states the consequence.
- Marathi and English from day one. No hardcoded UI strings.

## Definition of done for every task

1. `npm run typecheck` passes in server and client.
2. `npm run lint` passes.
3. The feature runs locally and you have exercised it with a real request or a real click.
4. New endpoints are listed in docs/api.md.
5. Tests exist for anything that computes money.

## Never

- Never hardcode a secret, API key or password.
- Never delete a collection or drop a database.
- Never change an existing response shape without updating the client in the same task.
- Never invent a field that is not in docs/schema.md. Propose the change instead.
 