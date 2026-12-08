# AgriBook 2.0 — 10-Minute Manual UI Verification Checklist

Run through these checks in a browser after a fresh demo seed to verify the UI behaviours that API checks alone cannot prove (visual layout, interactive season filtering, Recharts rendering, pending-approvals banner flow, and role isolation).

## Prerequisites

1. Run from the repository root (`d:\farm`):
   ```bash
   npm run seed
   npm run seed:demo
   npm run dev
   ```
2. Wait until both `api` (`http://localhost:3000/api/v1/health`) and `web` (`http://localhost:5173`) report ready.

---

## Checklist

1. **Log in as Owner (`http://localhost:5173/login`)**
   - **Login**: Phone `9800000001`, PIN `1234`.
   - **Expected**: Lands on the Owner Dashboard at `http://localhost:5173/`. Top-right **Season** dropdown defaults to **All Seasons**.

2. **Verify the Four Top Dashboard Financial Cards (`http://localhost:5173/`, All Seasons)**
   - **Login**: Owner (`9800000001` / `1234`).
   - **Expected figures on screen**:
     - **Total Expenses**: `Rs 1,12,500`
     - **Total Revenue**: `Rs 4,87,500`
     - **Net Profit**: `Rs 3,75,000` (green / positive styling)
     - **Cost / kg**: `Rs 9` with delta text `12,500 kg sold`
   - **Expected second-row counts**: **Plots** = `2`, **Active Cycles** = `2`, **Workers** = `3`, **Pending Approvals** = `0`.

3. **Verify the Season Dropdown Actively Changes Displayed Data (`http://localhost:5173/`)**
   - **Login**: Owner (`9800000001` / `1234`).
   - **Action A**: Open the **Season** dropdown and select **Kharif 2026**.
     - **Expected**: Cards and cycle list immediately re-render to Tomato only: **Total Expenses** = `Rs 41,000`, **Total Revenue** = `Rs 2,00,000`, **Net Profit** = `Rs 1,59,000`, **Cost / kg** = `Rs 5.13` (`8,000 kg sold`), **Active Cycles** = `1`.
   - **Action B**: Open the **Season** dropdown and select **Orchard Annual**.
     - **Expected**: Cards and cycle list immediately re-render to Mango only: **Total Expenses** = `Rs 71,500`, **Total Revenue** = `Rs 2,87,500`, **Net Profit** = `Rs 2,16,000`, **Cost / kg** = `Rs 15.89` (`4,500 kg sold`), **Active Cycles** = `1`.
   - **Action C**: If **Rabi 2026** (or any season with no cycles) is selected, verify cards show `Rs 0`, **Cost / kg** = `—`, **Active Cycles** = `0`, and clean empty states without errors.
   - Switch back to **All Seasons** before step 4.

4. **Verify Both Dashboard Charts Render with Real Data (`http://localhost:5173/`, All Seasons)**
   - **Login**: Owner (`9800000001` / `1234`).
   - **Expected — Cost Breakdown by Category (Donut Pie Chart)**:
     - Renders 5 non-empty coloured slices and matching legend rows totaling `Rs 1,12,500`:
       - **Daily Labour**: `Rs 37,500`
       - **Fertiliser**: `Rs 30,000`
       - **Seeds**: `Rs 22,000`
       - **Pesticide**: `Rs 13,500`
       - **Transport**: `Rs 9,500`
     - Hovering any slice displays a formatted `Rs ...` tooltip.
   - **Expected — Monthly Spend Trend (Line Chart)**:
     - Renders an interactive line curve with 8 data points spanning `2024-07` (`Rs 18,000`) through `2026-08` (`Rs 3,000`), formatted Y-axis INR ticks, and working hover tooltips.

5. **Verify the Pending-Approvals Card Baseline (`http://localhost:5173/`)**
   - **Login**: Owner (`9800000001` / `1234`).
   - **Expected right after a fresh seed**: **Pending Approvals** KPI card reads `0`, and the banner card below it reads **No pending partner approvals**.

6. **Verify Partner Scope and Trigger a Pending Approval Request (`http://localhost:5173/login`)**
   - Log out from Owner, then log in as **Partner (Ramesh)**: Phone `9800000002`, PIN `1234`.
   - **Expected URL**: `http://localhost:5173/partner`.
   - **Expected figures & isolation**:
     - **Net Partner Balance** shows `Farmer pays you Rs 70,500`.
     - **My cycles** shows only the partnered **Tomato** cycle (`Rs 41,000` expenses / `Rs 2,00,000` revenue). The solo **Mango** orchard (`Rs 71,500` / `Rs 2,87,500`) and farm-wide totals (`Rs 1,12,500` / `Rs 4,87,500`) must **not** appear anywhere.
     - Directly visiting `http://localhost:5173/` redirects or denies access to the owner dashboard.
   - **Trigger pending request**: Click **Submit Expense**, enter a test expense (for example `Rs 500` on **Tomato**), and save. Confirm it becomes a pending request rather than modifying cycle totals right away.

7. **Verify Pending-Approvals Card Appears for Owner (`http://localhost:5173/` -> `http://localhost:5173/requests`)**
   - Log back in as **Owner**: Phone `9800000001`, PIN `1234` at `http://localhost:5173/login`.
   - **Expected on `http://localhost:5173/`**:
     - **Pending Approvals** stat card updates from `0` to `1`.
     - The full-width banner card highlights in amber reading **`1 pending approval requests`** with **Review Requests**.
   - Click **Review Requests** → navigates to `http://localhost:5173/requests` showing Ramesh's `Rs 500` pending request. (Reject or withdraw it afterward if you want to keep the seeded `Rs 1,12,500` / `Rs 70,500` figures intact.)

8. **Verify Worker Role Isolation (`http://localhost:5173/login` -> `http://localhost:5173/worker`)**
   - Log out and log in as **Worker 1 (Ganesh)**: Phone `9800000011`, PIN `1234`.
   - **Expected URL**: `http://localhost:5173/worker`.
   - **Expected figures**: Worker home shows **`2` days** worked in the current month and balance **`Rs 600`** due (`Rs 900` earned minus `Rs 300` advance). Navigating to `http://localhost:5173/` does not expose owner farm financials or dashboard cards.
