import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function loadServerEnv(): Record<string, string> {
  const result: Record<string, string> = {};
  const envPath = path.resolve('server/.env');
  if (!fs.existsSync(envPath)) return result;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

const serverEnv = loadServerEnv();
const BASE_URL =
  process.env.SMOKE_BASE_URL?.trim() ||
  `http://localhost:${serverEnv.PORT || process.env.PORT || '3000'}/api/v1`;

interface ApiPayload<T> {
  data?: T;
  error?: { code: string; message: string };
}

async function reqJson<T>(
  urlPath: string,
  options: RequestInit = {},
  token?: string
): Promise<{ status: number; json: ApiPayload<T> }> {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {})
    }
  });
  const json = (await res.json()) as ApiPayload<T>;
  return { status: res.status, json };
}

function assertEq<T>(what: string, expected: T, actual: T, derivedFrom: string): void {
  const expText = JSON.stringify(expected);
  const actText = JSON.stringify(actual);
  if (actual !== expected) {
    console.error(`  ASSERT FAIL: ${what} | expected=${expText} actual=${actText} | derived=${derivedFrom}`);
    throw new Error(`Expected ${what} to be ${expText}, got ${actText} (derived from ${derivedFrom})`);
  }
  console.log(`  ASSERT: ${what} | expected=${expText} | derived=${derivedFrom}`);
}

function assertPresent(what: string, value: string | undefined | null, derivedFrom: string): string {
  const present = typeof value === 'string' && value.trim().length > 0;
  if (!present) {
    console.error(
      `  ASSERT FAIL: ${what} | expected="non-empty string" actual=${JSON.stringify(value ?? null)} | derived=${derivedFrom}`
    );
    throw new Error(`Expected ${what} to be non-empty, got ${JSON.stringify(value ?? null)} (derived from ${derivedFrom})`);
  }
  console.log(`  ASSERT: ${what} | expected="non-empty string" | derived=${derivedFrom}`);
  return value;
}

function assertAtLeast(what: string, minExpected: number, actual: number, derivedFrom: string): void {
  if (actual < minExpected) {
    console.error(
      `  ASSERT FAIL: ${what} | expected=>=${minExpected} actual=${actual} | derived=${derivedFrom}`
    );
    throw new Error(`Expected ${what} >= ${minExpected}, got ${actual} (derived from ${derivedFrom})`);
  }
  console.log(`  ASSERT: ${what} | expected=>=${minExpected} | derived=${derivedFrom}`);
}

async function runStep(name: string, fn: () => Promise<void>) {
  try {
    console.log(`\nSTEP: ${name}`);
    await fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name} ->`, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

async function main() {
  const imp = (rel: string) => import(pathToFileURL(path.resolve('server/dist', rel)).href);
  const adminPhone =
    process.env.SEED_ADMIN_PHONE?.trim() || serverEnv.SEED_ADMIN_PHONE?.trim() || '9999999999';
  const adminPin =
    process.env.SEED_ADMIN_PIN?.trim() || serverEnv.SEED_ADMIN_PIN?.trim() || '1234';
  const mongoUri = process.env.MONGODB_URI?.trim() || serverEnv.MONGODB_URI?.trim() || '';

  const suffix = Date.now().toString().slice(-6);

  const SCENARIO = {
    farmName: `Smoke Farm ${suffix}`,
    ownerName: 'Smoke Farmer',
    ownerPhone: `9601${suffix}`,
    ownerPin: '1234',
    partnerName: 'Smoke Partner',
    partnerPhone: `9602${suffix}`,
    partnerPin: '1234',
    partnerRole: 'partner' as const,
    workerName: 'Smoke Worker',
    workerPhone: `9603${suffix}`,
    workerPin: '1234',
    workerRole: 'worker' as const,
    revenueSharePct: 50,
    seedRule: { farmer_pct: 50, partner_pct: 50 },
    fertRule: { farmer_pct: 50, partner_pct: 50 },
    labourRule: { farmer_pct: 0, partner_pct: 100 },
    seedExpensePaise: 1_000_000, // Farmer pays, 50/50 split -> partner share 500,000
    fertExpensePaise: 600_000,   // Partner pays, 50/50 split -> partner credit 600,000, share 300,000
    labourExpensePaise: 400_000, // Farmer pays, 0/100 split -> partner share 400,000
    cashAdvancePaise: 200_000,   // Cash advance paid to partner -> debit 200,000
    saleQuantity: 1000,
    saleRatePaise: 3_500,        // Gross = 1000 * 3500 = 3,500,000
    saleDeductionPaise: 500_000  // Net = 3,500,000 - 500,000 = 3,000,000 -> 50% share = 1,500,000
  };

  let superToken = '';
  let farmId = '';
  let farmSlug = '';
  let ownerId = '';
  let createdOwnerPin = SCENARIO.ownerPin;
  let ownerToken = '';
  let partnerId = '';
  let partnerToken = '';
  let workerId = '';
  let workerToken = '';
  let plotId = '';
  let cycleId = '';
  let partnershipId = '';
  let seedCatId = '';
  let fertCatId = '';
  let labourCatId = '';

  const Farm = (await imp('db/models/Farm.js')).default;
  const User = (await imp('db/models/User.js')).default;
  const Plot = (await imp('db/models/Plot.js')).default;
  const CropCycle = (await imp('db/models/CropCycle.js')).default;
  const Partnership = (await imp('db/models/Partnership.js')).default;
  const SplitRule = (await imp('db/models/SplitRule.js')).default;
  const Expense = (await imp('db/models/Expense.js')).default;
  const ExpenseAllocation = (await imp('db/models/ExpenseAllocation.js')).default;
  const ExpenseCategory = (await imp('db/models/ExpenseCategory.js')).default;
  const Sale = (await imp('db/models/Sale.js')).default;
  const PartnerLedger = (await imp('db/models/PartnerLedger.js')).default;
  const Notification = (await imp('db/models/Notification.js')).default;
  const UserPlace = (await imp('db/models/UserPlace.js')).default;
  const AuditLog = (await imp('db/models/AuditLog.js')).default;

  try {
    await runStep('1. Superadmin login', async () => {
      const res = await reqJson<{ token: string; user: { role: string } }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ phone: adminPhone, password: adminPin })
      });
      assertEq('POST /auth/login HTTP status', 200, res.status, 'valid superadmin credentials');
      superToken = assertPresent(
        'superadmin auth token',
        res.json.data?.token,
        'POST /auth/login response for seeded superadmin'
      );
      assertEq(
        'superadmin authenticated role',
        'superadmin',
        res.json.data?.user?.role,
        'role of the seeded superadmin account'
      );
    });

    await runStep('2. Provision smoke farm & owner via /admin/farms', async () => {
      const res = await reqJson<{
        farm: { id: string; slug: string; name: string };
        owner: { id: string; phone: string };
        credentials: { pin: string };
      }>(
        '/admin/farms',
        {
          method: 'POST',
          body: JSON.stringify({
            farmName: SCENARIO.farmName,
            ownerName: SCENARIO.ownerName,
            ownerPhone: SCENARIO.ownerPhone,
            district: 'Nashik',
            language: 'en',
            plan: 'pro',
            pin: SCENARIO.ownerPin
          })
        },
        superToken
      );
      assertEq('POST /admin/farms HTTP status', 201, res.status, 'creating a new farm resource');
      farmId = assertPresent('created farm id', res.json.data?.farm?.id, 'POST /admin/farms response');
      farmSlug = assertPresent('created farm slug', res.json.data?.farm?.slug, 'POST /admin/farms response');
      ownerId = assertPresent('created owner id', res.json.data?.owner?.id, 'POST /admin/farms response');
      assertEq(
        'created farm name',
        SCENARIO.farmName,
        res.json.data?.farm?.name,
        'SCENARIO.farmName submitted to POST /admin/farms'
      );
      assertEq(
        'created owner phone',
        SCENARIO.ownerPhone,
        res.json.data?.owner?.phone,
        'SCENARIO.ownerPhone submitted to POST /admin/farms'
      );
      createdOwnerPin = assertPresent(
        'owner PIN credential returned once',
        res.json.data?.credentials?.pin,
        'SCENARIO.ownerPin passed to POST /admin/farms'
      );
      assertEq(
        'returned owner credential PIN',
        SCENARIO.ownerPin,
        createdOwnerPin,
        'SCENARIO.ownerPin submitted to POST /admin/farms'
      );
    });

    await runStep('3. Owner login & create partner + worker users', async () => {
      const login = await reqJson<{ token: string; user: { id: string; role: string } }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ phone: SCENARIO.ownerPhone, pin: createdOwnerPin, farmSlug })
      });
      assertEq('Owner POST /auth/login HTTP status', 200, login.status, 'valid owner phone + createdOwnerPin + farmSlug');
      ownerToken = assertPresent('owner auth token', login.json.data?.token, 'owner login response');
      assertEq('owner user id', ownerId, login.json.data?.user?.id, 'ownerId returned by POST /admin/farms');
      assertEq('owner user role', 'owner', login.json.data?.user?.role, 'farm owner role created by /admin/farms');

      const [pRes, wRes] = await Promise.all([
        reqJson<{ id: string; role: string }>(
          '/auth/users',
          {
            method: 'POST',
            body: JSON.stringify({
              name: SCENARIO.partnerName,
              phone: SCENARIO.partnerPhone,
              pin: SCENARIO.partnerPin,
              role: SCENARIO.partnerRole
            })
          },
          ownerToken
        ),
        reqJson<{ id: string; role: string }>(
          '/auth/users',
          {
            method: 'POST',
            body: JSON.stringify({
              name: SCENARIO.workerName,
              phone: SCENARIO.workerPhone,
              pin: SCENARIO.workerPin,
              role: SCENARIO.workerRole
            })
          },
          ownerToken
        )
      ]);
      assertEq('Partner POST /auth/users HTTP status', 201, pRes.status, 'creating partner user');
      assertEq('Worker POST /auth/users HTTP status', 201, wRes.status, 'creating worker user');
      partnerId = assertPresent('created partner id', pRes.json.data?.id, 'partner creation response');
      workerId = assertPresent('created worker id', wRes.json.data?.id, 'worker creation response');
      assertEq(
        'created partner role',
        SCENARIO.partnerRole,
        pRes.json.data?.role,
        'SCENARIO.partnerRole submitted to POST /auth/users'
      );
      assertEq(
        'created worker role',
        SCENARIO.workerRole,
        wRes.json.data?.role,
        'SCENARIO.workerRole submitted to POST /auth/users'
      );
    });

    await runStep('4. Partner & Worker login verification', async () => {
      const [pLogin, wLogin] = await Promise.all([
        reqJson<{ token: string; user: { id: string; role: string } }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ phone: SCENARIO.partnerPhone, pin: SCENARIO.partnerPin, farmSlug })
        }),
        reqJson<{ token: string; user: { id: string; role: string } }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ phone: SCENARIO.workerPhone, pin: SCENARIO.workerPin, farmSlug })
        })
      ]);
      assertEq('Partner POST /auth/login HTTP status', 200, pLogin.status, 'valid partner phone + partnerPin + farmSlug');
      assertEq('Worker POST /auth/login HTTP status', 200, wLogin.status, 'valid worker phone + workerPin + farmSlug');
      partnerToken = assertPresent('partner auth token', pLogin.json.data?.token, 'partner login response');
      workerToken = assertPresent('worker auth token', wLogin.json.data?.token, 'worker login response');
      assertEq('partner login user id', partnerId, pLogin.json.data?.user?.id, 'partnerId created in Step 3');
      assertEq('partner login user role', SCENARIO.partnerRole, pLogin.json.data?.user?.role, 'SCENARIO.partnerRole from Step 3');
      assertEq('worker login user id', workerId, wLogin.json.data?.user?.id, 'workerId created in Step 3');
      assertEq('worker login user role', SCENARIO.workerRole, wLogin.json.data?.user?.role, 'SCENARIO.workerRole from Step 3');

      const [meP, meW] = await Promise.all([
        reqJson<{ user: { id: string; role: string } }>('/auth/me', {}, partnerToken),
        reqJson<{ user: { id: string; role: string } }>('/auth/me', {}, workerToken)
      ]);
      assertEq('Partner GET /auth/me HTTP status', 200, meP.status, 'authenticated partner token');
      assertEq('Worker GET /auth/me HTTP status', 200, meW.status, 'authenticated worker token');
      assertEq('Partner /auth/me user id', partnerId, meP.json.data?.user?.id, 'partnerId created in Step 3');
      assertEq('Worker /auth/me user id', workerId, meW.json.data?.user?.id, 'workerId created in Step 3');
    });

    await runStep('5. Create plot, cycle, and partnership with explicit split rules', async () => {
      const plotRes = await reqJson<{ id: string }>(
        '/plots',
        { method: 'POST', body: JSON.stringify({ name: 'Smoke Plot', area: 1, area_unit: 'acre' }) },
        ownerToken
      );
      assertEq('POST /plots HTTP status', 201, plotRes.status, 'creating a new plot');
      plotId = assertPresent('created plot id', plotRes.json.data?.id, 'POST /plots response');

      const cycleRes = await reqJson<{ id: string }>(
        '/cycles',
        {
          method: 'POST',
          body: JSON.stringify({
            plot_id: plotId,
            crop_name: 'Tomato',
            mode: 'batch',
            season_label: 'kharif2026',
            planting_date: '2026-06-01',
            expected_harvest_date: '2026-09-30',
            has_partnership: true
          })
        },
        ownerToken
      );
      assertEq('POST /cycles HTTP status', 201, cycleRes.status, 'creating a new batch crop cycle');
      cycleId = assertPresent('created cycle id', cycleRes.json.data?.id, 'POST /cycles response');

      const catsRes = await reqJson<Array<{ category_id: string; category_name: string }>>(
        '/partnerships/template',
        {},
        ownerToken
      );
      assertEq('GET /partnerships/template HTTP status', 200, catsRes.status, 'fetching farm category templates');
      const categories = catsRes.json.data ?? [];
      assertAtLeast('template categories count', 1, categories.length, 'default categories copied on farm provisioning');

      const seedCat = categories.find((c) => /^Seeds/i.test(c.category_name)) ?? categories[0]!;
      const fertCat = categories.find((c) => /Fertilis/i.test(c.category_name)) ?? categories[0]!;
      const labourCat = categories.find((c) => /Daily Labour/i.test(c.category_name)) ?? categories[0]!;
      seedCatId = seedCat.category_id;
      fertCatId = fertCat.category_id;
      labourCatId = labourCat.category_id;

      const explicitRules = [
        {
          category_id: seedCatId,
          category_name: seedCat.category_name,
          farmer_pct: SCENARIO.seedRule.farmer_pct,
          partner_pct: SCENARIO.seedRule.partner_pct
        },
        {
          category_id: fertCatId,
          category_name: fertCat.category_name,
          farmer_pct: SCENARIO.fertRule.farmer_pct,
          partner_pct: SCENARIO.fertRule.partner_pct
        },
        {
          category_id: labourCatId,
          category_name: labourCat.category_name,
          farmer_pct: SCENARIO.labourRule.farmer_pct,
          partner_pct: SCENARIO.labourRule.partner_pct
        }
      ];

      const psRes = await reqJson<{ id?: string; partnership?: { id: string } }>(
        `/cycles/${cycleId}/partners`,
        {
          method: 'POST',
          body: JSON.stringify({
            partner_user_id: partnerId,
            revenue_share_pct: SCENARIO.revenueSharePct,
            approval_required: true,
            rules: explicitRules
          })
        },
        ownerToken
      );
      assertEq('POST /cycles/:id/partners HTTP status', 201, psRes.status, 'adding partner to cycle');
      const createdPid = psRes.json.data?.partnership?.id ?? psRes.json.data?.id ?? '';
      partnershipId = assertPresent('created partnership id', createdPid, 'POST /cycles/:id/partners response');
    });

    await runStep(
      '6. Create expenses (farmer + partner paid, idempotent retry), cash advance, sale with deduction, and verify partner shares & balance',
      async () => {
        const expUuid = `smoke-exp-seed-${suffix}`;
        const seedExpPayload = {
          client_uuid: expUuid,
          cycle_id: cycleId,
          plot_id: plotId,
          category_id: seedCatId,
          amount_paise: SCENARIO.seedExpensePaise,
          paid_by_user_id: ownerId,
          expense_date: '2026-06-15',
          description: 'Smoke seeds'
        };

        const expRes1 = await reqJson<{
          id: string;
          allocations?: Array<{ party_type: string; amount_paise: number }>;
        }>(
          '/expenses',
          { method: 'POST', body: JSON.stringify(seedExpPayload) },
          ownerToken
        );
        assertEq('Seeds POST /expenses HTTP status', 201, expRes1.status, 'creating new seed expense');
        const seedExpId = assertPresent('seed expense id', expRes1.json.data?.id, 'Seeds POST /expenses response');

        const expectedSeedPartnerShare = Math.floor(
          (SCENARIO.seedExpensePaise * SCENARIO.seedRule.partner_pct) / 100
        );
        const actualSeedPartnerAlloc = expRes1.json.data?.allocations?.find(
          (a) => a.party_type === 'partner'
        )?.amount_paise;
        assertEq(
          'Seeds expense partner allocation (paise)',
          expectedSeedPartnerShare,
          actualSeedPartnerAlloc,
          `floor(${SCENARIO.seedExpensePaise} * ${SCENARIO.seedRule.partner_pct} / 100)`
        );

        const expRes2 = await reqJson<{ id: string }>(
          '/expenses',
          { method: 'POST', body: JSON.stringify(seedExpPayload) },
          ownerToken
        );
        assertEq(
          'Seeds retry POST /expenses HTTP status',
          200,
          expRes2.status,
          `idempotent retry with duplicate client_uuid "${expUuid}"`
        );
        assertEq(
          'Seeds retry returned expense id',
          seedExpId,
          expRes2.json.data?.id,
          'seedExpId returned on first POST /expenses with same client_uuid'
        );

        // Partner-paid input expense (50/50) -> tests payer != bearer & expense_paid credit
        const fertRes = await reqJson<{
          id: string;
          allocations?: Array<{ party_type: string; amount_paise: number }>;
        }>(
          '/expenses',
          {
            method: 'POST',
            body: JSON.stringify({
              client_uuid: `smoke-exp-fert-${suffix}`,
              cycle_id: cycleId,
              plot_id: plotId,
              category_id: fertCatId,
              amount_paise: SCENARIO.fertExpensePaise,
              paid_by_user_id: partnerId,
              expense_date: '2026-06-20',
              description: 'Smoke fertiliser (partner paid)'
            })
          },
          ownerToken
        );
        assertEq('Fertiliser POST /expenses HTTP status', 201, fertRes.status, 'creating partner-paid fertiliser expense');
        const expectedFertPartnerShare = Math.floor(
          (SCENARIO.fertExpensePaise * SCENARIO.fertRule.partner_pct) / 100
        );
        const actualFertPartnerAlloc = fertRes.json.data?.allocations?.find(
          (a) => a.party_type === 'partner'
        )?.amount_paise;
        assertEq(
          'Fertiliser expense partner allocation (paise)',
          expectedFertPartnerShare,
          actualFertPartnerAlloc,
          `floor(${SCENARIO.fertExpensePaise} * ${SCENARIO.fertRule.partner_pct} / 100)`
        );

        // Farmer-paid labour expense (0/100 to partner) -> tests category-specific split rule
        const labourRes = await reqJson<{
          id: string;
          allocations?: Array<{ party_type: string; amount_paise: number }>;
        }>(
          '/expenses',
          {
            method: 'POST',
            body: JSON.stringify({
              client_uuid: `smoke-exp-labour-${suffix}`,
              cycle_id: cycleId,
              plot_id: plotId,
              category_id: labourCatId,
              amount_paise: SCENARIO.labourExpensePaise,
              paid_by_user_id: ownerId,
              expense_date: '2026-07-05',
              description: 'Smoke labour'
            })
          },
          ownerToken
        );
        assertEq('Labour POST /expenses HTTP status', 201, labourRes.status, 'creating labour expense');
        const expectedLabourPartnerShare = Math.floor(
          (SCENARIO.labourExpensePaise * SCENARIO.labourRule.partner_pct) / 100
        );
        const actualLabourPartnerAlloc = labourRes.json.data?.allocations?.find(
          (a) => a.party_type === 'partner'
        )?.amount_paise;
        assertEq(
          'Labour expense partner allocation (paise)',
          expectedLabourPartnerShare,
          actualLabourPartnerAlloc,
          `floor(${SCENARIO.labourExpensePaise} * ${SCENARIO.labourRule.partner_pct} / 100)`
        );

        // Cash advance to partner -> debits partner balance
        const advRes = await reqJson<{ id: string }>(
          `/partnerships/${partnershipId}/ledger`,
          {
            method: 'POST',
            body: JSON.stringify({
              type: 'cash_advance',
              amount_paise: SCENARIO.cashAdvancePaise,
              entry_date: '2026-07-15',
              narration: 'Smoke cash advance to partner'
            })
          },
          ownerToken
        );
        assertEq('POST /partnerships/:id/ledger HTTP status', 201, advRes.status, 'recording cash advance ledger entry');

        // Sale with mandi deduction, received by farmer
        const saleRes = await reqJson<{
          id: string;
          gross_paise: number;
          deductions_total_paise: number;
          net_paise: number;
        }>(
          '/revenue',
          {
            method: 'POST',
            body: JSON.stringify({
              client_uuid: `smoke-sale-${suffix}`,
              cycle_id: cycleId,
              plot_id: plotId,
              sale_date: '2026-08-20',
              buyer_name: 'Smoke Buyer',
              quantity: SCENARIO.saleQuantity,
              unit: 'kg',
              rate_paise: SCENARIO.saleRatePaise,
              deductions: [{ type: 'commission', amount_paise: SCENARIO.saleDeductionPaise, note: 'Mandi fee' }],
              received_by_user_id: ownerId,
              payment_status: 'paid'
            })
          },
          ownerToken
        );
        assertEq('POST /revenue HTTP status', 201, saleRes.status, 'creating sale with commission deduction');

        const expectedGrossPaise = Math.round(SCENARIO.saleQuantity * SCENARIO.saleRatePaise);
        const expectedNetPaise = expectedGrossPaise - SCENARIO.saleDeductionPaise;
        assertEq(
          'Sale net_paise',
          expectedNetPaise,
          saleRes.json.data?.net_paise,
          `round(${SCENARIO.saleQuantity} * ${SCENARIO.saleRatePaise}) - ${SCENARIO.saleDeductionPaise}`
        );

        // Derive all expected partner shares & ledger balance purely from SCENARIO
        const expectedPartnerExpenseSharePaise =
          expectedSeedPartnerShare + expectedFertPartnerShare + expectedLabourPartnerShare;
        const expectedPartnerPaidExpenseCreditPaise = SCENARIO.fertExpensePaise;
        const expectedPartnerRevenueSharePaise = Math.floor(
          (expectedNetPaise * SCENARIO.revenueSharePct) / 100
        );
        const expectedTotalDebitPaise = expectedPartnerExpenseSharePaise + SCENARIO.cashAdvancePaise;
        const expectedTotalCreditPaise =
          expectedPartnerPaidExpenseCreditPaise + expectedPartnerRevenueSharePaise;
        const expectedLedgerBalancePaise = expectedTotalCreditPaise - expectedTotalDebitPaise;
        const expectedPartnerProfitPaise =
          expectedPartnerRevenueSharePaise - expectedPartnerExpenseSharePaise;

        const [ledgerRes, fairnessRes] = await Promise.all([
          reqJson<{
            lines: Array<{ type: string; debit_paise: number; credit_paise: number }>;
            total_debit_paise: number;
            total_credit_paise: number;
            balance_paise: number;
          }>(`/partnerships/${partnershipId}/ledger`, {}, ownerToken),
          reqJson<{
            partner_expense_share_paise: number;
            partner_revenue_share_paise: number;
            partner_profit_paise: number;
          }>(`/partnerships/${partnershipId}/fairness`, {}, ownerToken)
        ]);

        assertEq('GET /partnerships/:id/ledger HTTP status', 200, ledgerRes.status, 'fetching partnership ledger');
        assertEq('GET /partnerships/:id/fairness HTTP status', 200, fairnessRes.status, 'fetching partnership fairness summary');

        const lines = ledgerRes.json.data?.lines ?? [];
        const actualLedgerExpenseShare = lines
          .filter((l) => l.type === 'expense_share')
          .reduce((s, l) => s + l.debit_paise, 0);
        const actualLedgerExpensePaid = lines
          .filter((l) => l.type === 'expense_paid')
          .reduce((s, l) => s + l.credit_paise, 0);
        const actualLedgerCashAdvance = lines
          .filter((l) => l.type === 'cash_advance')
          .reduce((s, l) => s + l.debit_paise, 0);
        const actualLedgerRevenueShare = lines
          .filter((l) => l.type === 'revenue_share')
          .reduce((s, l) => s + l.credit_paise, 0);

        assertEq(
          'Ledger partner expense share total (paise)',
          expectedPartnerExpenseSharePaise,
          actualLedgerExpenseShare,
          `${expectedSeedPartnerShare} (seeds) + ${expectedFertPartnerShare} (fert) + ${expectedLabourPartnerShare} (labour)`
        );
        assertEq(
          'Ledger partner-paid expense credit (paise)',
          expectedPartnerPaidExpenseCreditPaise,
          actualLedgerExpensePaid,
          `SCENARIO.fertExpensePaise paid by partner (${SCENARIO.fertExpensePaise})`
        );
        assertEq(
          'Ledger cash advance debit (paise)',
          SCENARIO.cashAdvancePaise,
          actualLedgerCashAdvance,
          `SCENARIO.cashAdvancePaise (${SCENARIO.cashAdvancePaise})`
        );
        assertEq(
          'Ledger partner revenue share (paise)',
          expectedPartnerRevenueSharePaise,
          actualLedgerRevenueShare,
          `floor(${expectedNetPaise} net sale * ${SCENARIO.revenueSharePct}% revenue_share_pct)`
        );
        assertEq(
          'Ledger total_debit_paise',
          expectedTotalDebitPaise,
          ledgerRes.json.data?.total_debit_paise,
          `${expectedPartnerExpenseSharePaise} (expense shares) + ${SCENARIO.cashAdvancePaise} (cash advance)`
        );
        assertEq(
          'Ledger total_credit_paise',
          expectedTotalCreditPaise,
          ledgerRes.json.data?.total_credit_paise,
          `${expectedPartnerPaidExpenseCreditPaise} (partner-paid expense) + ${expectedPartnerRevenueSharePaise} (revenue share)`
        );
        assertEq(
          'Final ledger balance_paise',
          expectedLedgerBalancePaise,
          ledgerRes.json.data?.balance_paise,
          `${expectedTotalCreditPaise} (total_credit_paise) - ${expectedTotalDebitPaise} (total_debit_paise)`
        );
        assertEq(
          'Fairness partner_expense_share_paise',
          expectedPartnerExpenseSharePaise,
          fairnessRes.json.data?.partner_expense_share_paise,
          `${expectedSeedPartnerShare} + ${expectedFertPartnerShare} + ${expectedLabourPartnerShare}`
        );
        assertEq(
          'Fairness partner_revenue_share_paise',
          expectedPartnerRevenueSharePaise,
          fairnessRes.json.data?.partner_revenue_share_paise,
          `floor(${expectedNetPaise} * ${SCENARIO.revenueSharePct} / 100)`
        );
        assertEq(
          'Fairness partner_profit_paise',
          expectedPartnerProfitPaise,
          fairnessRes.json.data?.partner_profit_paise,
          `${expectedPartnerRevenueSharePaise} (revenue share) - ${expectedPartnerExpenseSharePaise} (expense share)`
        );
      }
    );

    console.log('\nSMOKE SUITE PASSED ALL 6 STEPS CLEANLY.');
  } finally {
    if (farmId && mongoUri) {
      if (Farm.base.connection.readyState === 0) {
        await Farm.base.connect(mongoUri);
      }
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        Notification.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        SplitRule.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        UserPlace.deleteMany({ user_id: ownerId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteMany({ _id: farmId })
      ]);
      await Farm.base.disconnect();
    }
  }
}

main().catch((err) => {
  console.error('\nSMOKE SUITE FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
