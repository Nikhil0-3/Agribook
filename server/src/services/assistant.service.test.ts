import http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../config/logger.js';
import AuditLog from '../db/models/AuditLog.js';
import CommodityMaster from '../db/models/CommodityMaster.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { createApp } from '../index.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import {
  ASSISTANT_TOOLS,
  buildAssistantSystemPrompt,
  setAssistantProviderExecutorForTest,
  verifyAndFinalizeAssistantAnswer
} from './assistant.service.js';
import { matchAssistantRuleIntent } from './assistantRules.service.js';

interface ParsedSseResult {
  status: number;
  headers: Headers;
  events: Array<{ event: string; data: Record<string, unknown> }>;
  fullText: string;
  jsonBody?: Record<string, unknown>;
}

async function postAssistant(
  baseUrl: string,
  token: string,
  question: string
): Promise<ParsedSseResult> {
  const res = await fetch(`${baseUrl}/api/v1/assistant/ask`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ question })
  });

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream')) {
    const jsonBody = (await res.json()) as Record<string, unknown>;
    return { status: res.status, headers: res.headers, events: [], fullText: '', jsonBody };
  }

  const raw = await res.text();
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  let fullText = '';

  for (const block of raw.split('\n\n')) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    let eventName = 'message';
    let dataStr = '';
    for (const line of trimmed.split(/\r?\n/)) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      if (line.startsWith('data:')) dataStr += line.slice(5).trim();
    }
    if (!dataStr) continue;
    const data = JSON.parse(dataStr) as Record<string, unknown>;
    events.push({ event: eventName, data });
    if (eventName === 'delta' && typeof data.text === 'string') {
      fullText += data.text;
    }
  }

  return { status: res.status, headers: res.headers, events, fullText };
}

describe('assistant service & /api/v1/assistant/ask integration', () => {
  const tag = Date.now().toString();
  let server: http.Server;
  let baseUrl = '';
  let mockOpenAiServer: http.Server;
  let mockOpenAiUrl = '';

  let ownerToken = '';
  let partnerToken = '';
  let workerToken = '';
  let ownerFarmId = '';
  let secondOwnerToken = '';
  let rateTestOwnerToken = '';

  beforeAll(async () => {
    const dbCfg = getTestDbConfig();
    assertTestDbName(dbCfg.dbName);
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(dbCfg.uri, { dbName: dbCfg.dbName });
    }

    const pinHash = await bcrypt.hash('4829', 10);
    const [farmA, farmB] = await Promise.all([
      Farm.create({
        name: 'Baleshwar Assistant Farm',
        slug: `baleshwar-ast-${tag}`,
        plan: 'pro',
        area_unit: 'guntha',
        district: 'Pune',
        language: 'mr'
      }),
      Farm.create({
        name: 'Other Isolated Farm',
        slug: `other-ast-${tag}`,
        plan: 'pro',
        area_unit: 'guntha',
        district: 'Nashik',
        language: 'en'
      })
    ]);
    ownerFarmId = farmA._id.toString();

    const [owner, partner, worker, secondOwner, rateOwner] = await Promise.all([
      User.create({
        farm_id: farmA._id,
        name: 'Shivaji Patil',
        phone: `9800${tag.slice(-6)}`,
        role: 'owner',
        pin_hash: pinHash,
        language: 'mr',
        use_english_numerals: true,
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Ramesh Patil',
        phone: `9801${tag.slice(-6)}`,
        role: 'partner',
        pin_hash: pinHash,
        language: 'mr',
        use_english_numerals: true,
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Ganesh Shinde',
        phone: `9802${tag.slice(-6)}`,
        role: 'worker',
        pin_hash: pinHash,
        language: 'mr',
        is_active: true
      }),
      User.create({
        farm_id: farmB._id,
        name: 'Other Owner',
        phone: `9803${tag.slice(-6)}`,
        role: 'owner',
        pin_hash: pinHash,
        language: 'en',
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Rate Limit User',
        phone: `9804${tag.slice(-6)}`,
        role: 'owner',
        pin_hash: pinHash,
        language: 'en',
        is_active: true
      })
    ]);

    farmA.set('owner_user_id', owner._id);
    farmB.set('owner_user_id', secondOwner._id);
    await Promise.all([farmA.save(), farmB.save()]);

    const [crop, plotA, plotB, catA, catB] = await Promise.all([
      Crop.create({
        name: `Tomato Assistant ${tag}`,
        names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
        default_mode: 'batch',
        sale_unit: 'kg'
      }),
      Plot.create({ farm_id: farmA._id, name: 'Plot 1', area: 20, area_unit: 'guntha' }),
      Plot.create({ farm_id: farmB._id, name: 'Other Plot', area: 10, area_unit: 'acre' }),
      ExpenseCategory.create({
        farm_id: farmA._id,
        name: 'Seeds',
        names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
        group: 'seeds',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      }),
      ExpenseCategory.create({
        farm_id: farmB._id,
        name: 'Seeds',
        names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
        group: 'seeds',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      })
    ]);

    const [cycleA, cycleB] = await Promise.all([
      CropCycle.create({
        farm_id: farmA._id,
        plot_id: plotA._id,
        crop_id: crop._id,
        crop_name: 'Tomato',
        mode: 'batch',
        season_label: 'Kharif 2026',
        planting_date: new Date('2026-06-01T00:00:00.000Z'),
        area: 20,
        has_partnership: true,
        status: 'active'
      }),
      CropCycle.create({
        farm_id: farmB._id,
        plot_id: plotB._id,
        crop_id: crop._id,
        crop_name: 'Secret Farm B Onion',
        mode: 'batch',
        season_label: 'Kharif 2026',
        planting_date: new Date('2026-06-01T00:00:00.000Z'),
        area: 10,
        has_partnership: true,
        status: 'active'
      })
    ]);

    const partnershipA = await Partnership.create({
      farm_id: farmA._id,
      cycle_id: cycleA._id,
      partner_user_id: partner._id,
      partner_name: 'Ramesh Patil',
      revenue_share_pct: 50,
      status: 'active',
      balance_paise: 7_250_000
    });

    await Partnership.create({
      farm_id: farmB._id,
      cycle_id: cycleB._id,
      partner_user_id: secondOwner._id,
      partner_name: 'Secret Partner',
      revenue_share_pct: 50,
      status: 'active',
      balance_paise: 9_990_000
    });

    await PartnerLedger.create({
      farm_id: farmA._id,
      partnership_id: partnershipA._id,
      entry_date: new Date('2026-12-01T00:00:00.000Z'),
      type: 'revenue_share',
      credit_paise: 7_250_000,
      debit_paise: 0,
      narration: 'Partner share balance',
      status: 'posted'
    });

    // Cycle A profit: 2,00,000 net sale - 41,000 expenses = 1,59,000 net profit
    await Promise.all([
      Expense.create({
        farm_id: farmA._id,
        cycle_id: cycleA._id,
        plot_id: plotA._id,
        category_id: catA._id,
        description: 'Tomato seeds and nursery',
        amount_paise: 4_100_000,
        paid_by_user_id: owner._id,
        expense_date: new Date(),
        status: 'posted'
      }),
      Expense.create({
        farm_id: farmB._id,
        cycle_id: cycleB._id,
        plot_id: plotB._id,
        category_id: catB._id,
        description: 'Secret Farm B expense',
        amount_paise: 9_100_000,
        paid_by_user_id: secondOwner._id,
        expense_date: new Date(),
        status: 'posted'
      }),
      Sale.create({
        farm_id: farmA._id,
        cycle_id: cycleA._id,
        plot_id: plotA._id,
        sale_date: new Date(Date.now() - 25 * 86_400_000),
        buyer_name: 'Pune Buyer Co',
        buyer_type: 'trader',
        grade: 'A',
        quantity: 8000,
        unit: 'kg',
        rate_paise: 2500,
        gross_paise: 20_000_000,
        deductions: [],
        deductions_total_paise: 0,
        net_paise: 20_000_000,
        payment_status: 'unpaid',
        status: 'posted'
      }),
      CommodityMaster.updateOne(
        { canonical_key: 'tomato' },
        {
          $setOnInsert: {
            canonical_key: 'tomato',
            canonical_name: 'Tomato',
            names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
            category: 'vegetable',
            aliases: ['tamatar'],
            is_active: true
          }
        },
        { upsert: true }
      ),
      MandiPrice.updateOne(
        {
          commodity_key: 'tomato',
          market: 'Pune APMC',
          arrival_date: new Date('2026-12-10T00:00:00.000Z')
        },
        {
          $setOnInsert: {
            commodity: 'Tomato',
            commodity_key: 'tomato',
            market: 'Pune APMC',
            district: 'Pune',
            state: 'Maharashtra',
            arrival_date: new Date('2026-12-10T00:00:00.000Z'),
            min_paise: 200_000,
            max_paise: 260_000,
            modal_paise: 240_000,
            unit: 'quintal'
          }
        },
        { upsert: true }
      )
    ]);

    // Mock OpenAI-compatible HTTP server so we exercise the real HTTP tool-calling transport
    mockOpenAiServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        messages: Array<{ role: string; content?: string; tool_calls?: unknown[] }>;
      };

      const userMsg = body.messages.find((m) => m.role === 'user')?.content ?? '';
      const toolMsgs = body.messages.filter((m) => m.role === 'tool');

      res.setHeader('Content-Type', 'application/json');

      if (userMsg.includes('पुढच्या वर्षी काय पेरू')) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'पुढच्या वर्षी टोमॅटो लावा आणि युरीया वापरा.'
                }
              }
            ]
          })
        );
        return;
      }

      if (userMsg.includes('रमेश') && toolMsgs.length === 0) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_partner_1',
                      type: 'function',
                      function: {
                        name: 'getPartnerBalance',
                        arguments: JSON.stringify({ partner_name: 'रमेश' })
                      }
                    }
                  ]
                }
              }
            ]
          })
        );
        return;
      }

      if (userMsg.includes('पीक नफा') && toolMsgs.length === 0) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_cycle_1',
                      type: 'function',
                      function: {
                        name: 'getCycleProfit',
                        arguments: JSON.stringify({})
                      }
                    }
                  ]
                }
              }
            ]
          })
        );
        return;
      }

      if (toolMsgs.length > 0) {
        const parsedTool = JSON.parse(toolMsgs[0]?.content ?? '{}') as Record<string, unknown>;
        if (userMsg.includes('रमेश')) {
          const partners = parsedTool.partners as Array<{
            partner_name: string;
            formatted_amount: string;
          }>;
          const p = partners[0]!;
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: `${p.partner_name} यांना ${p.formatted_amount} देणे बाकी आहे.`
                  }
                }
              ]
            })
          );
          return;
        }
        if (userMsg.includes('पीक नफा')) {
          const cycles = parsedTool.cycles as Array<{
            crop_name: string;
            formatted_profit: string;
          }>;
          const c = cycles[0]!;
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: `${c.crop_name} हंगामाचा निव्वळ नफा ${c.formatted_profit} आहे.`
                  }
                }
              ]
            })
          );
          return;
        }
      }

      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'मी केवळ शेतातील नोंदी तपासू शकतो.' } }]
        })
      );
    });

    await new Promise<void>((resolve) => {
      mockOpenAiServer.listen(0, '127.0.0.1', () => {
        const addr = mockOpenAiServer.address();
        if (addr && typeof addr === 'object') {
          mockOpenAiUrl = `http://127.0.0.1:${addr.port}/v1`;
        }
        resolve();
      });
    });

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve(s);
      });
    });

    const login = async (phone: string) => {
      const r = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: '4829' })
      });
      const data = (await r.json()) as { data: { token: string } };
      return data.data.token;
    };

    [ownerToken, partnerToken, workerToken, secondOwnerToken, rateTestOwnerToken] =
      await Promise.all([
        login(owner.phone),
        login(partner.phone),
        login(worker.phone),
        login(secondOwner.phone),
        login(rateOwner.phone)
      ]);
  });

  beforeEach(() => {
    setAssistantProviderExecutorForTest(null);
    process.env.ASSISTANT_API_KEY = 'test-assistant-key';
    process.env.ASSISTANT_PROVIDER = 'openai';
    process.env.ASSISTANT_BASE_URL = mockOpenAiUrl;
  });

  afterAll(async () => {
    setAssistantProviderExecutorForTest(null);
    delete process.env.ASSISTANT_API_KEY;
    delete process.env.ASSISTANT_PROVIDER;
    delete process.env.ASSISTANT_BASE_URL;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (mockOpenAiServer) {
      await new Promise<void>((resolve) => mockOpenAiServer.close(() => resolve()));
    }
  });

  it('keeps the assistant enabled and answers covered intents + fallback cleanly when ASSISTANT_API_KEY is empty', async () => {
    process.env.ASSISTANT_API_KEY = '';
    setAssistantProviderExecutorForTest(null);

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const meJson = (await meRes.json()) as {
      data: { assistant_enabled: boolean; assistant_llm_enabled?: boolean };
    };
    expect(meRes.status).toBe(200);
    expect(meJson.data.assistant_enabled).toBe(true);
    expect(meJson.data.assistant_llm_enabled).toBe(false);

    // Covered rule intent works via SSE /ask with zero API key
    const askRes = await postAssistant(baseUrl, ownerToken, 'पीक नफा किती?');
    expect(askRes.status).toBe(200);
    expect(askRes.fullText).toContain('1,59,000');

    // Sync /query endpoint tests covered intents in multiple languages + no-data + unknown fallback
    const queryJson = async (token: string, question: string, lang?: string) => {
      const r = await fetch(`${baseUrl}/api/v1/assistant/query`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ question, lang })
      });
      return { status: r.status, body: (await r.json()) as { data: Record<string, unknown> } };
    };

    const qPartner = await queryJson(ownerToken, 'How much is the partner balance?', 'en');
    expect(qPartner.status).toBe(200);
    expect(qPartner.body.data.mode).toBe('rule');
    expect(qPartner.body.data.answer).toContain('72,500');

    const qProfit = await queryJson(ownerToken, 'फसल का शुद्ध लाभ कितना है?', 'hi');
    expect(qProfit.status).toBe(200);
    expect(qProfit.body.data.answer).toContain('1,59,000');

    const qMandi = await queryJson(ownerToken, 'टोमॅटो बाजारभाव किती आहे?', 'mr');
    expect(qMandi.status).toBe(200);
    expect(qMandi.body.data.answer).toContain('2,400');

    const qNoDataMandi = await queryJson(ownerToken, 'What is the Saffron mandi price?', 'en');
    expect(qNoDataMandi.status).toBe(200);
    expect(qNoDataMandi.body.data.has_data).toBe(false);
    expect(String(qNoDataMandi.body.data.answer)).toMatch(/No mandi price records found/i);

    const qAttendanceEmpty = await queryJson(ownerToken, 'What is attendance today?', 'en');
    expect(qAttendanceEmpty.status).toBe(200);
    expect(qAttendanceEmpty.body.data.answer).toBe('No attendance recorded today.');

    const qPlots = await queryJson(ownerToken, 'How many plots do we have?', 'en');
    expect(qPlots.status).toBe(200);
    expect(qPlots.body.data.answer).toContain('1');

    const qUnknown = await queryJson(ownerToken, 'Tell me a cricket joke', 'en');
    expect(qUnknown.status).toBe(200);
    expect(qUnknown.body.data.mode).toBe('fallback');
    expect(qUnknown.body.data.answer).toBe('I can answer these:');
    expect(qUnknown.body.data.suggestions as string[]).toHaveLength(6);

    process.env.ASSISTANT_API_KEY = 'test-assistant-key';
  });

  it('restricts POST /api/v1/assistant/ask to owner and partner only (403 for worker)', async () => {
    const workerRes = await postAssistant(baseUrl, workerToken, 'पीक नफा किती?');
    expect(workerRes.status).toBe(403);
  });

  it('answers the three Marathi exchanges accurately with real DB figures, refusal to advise, and clean audit logs', async () => {
    // 1. "रमेशला किती द्यायचे?" -> exact ledger figure 72,500
    const q1 = await postAssistant(baseUrl, ownerToken, 'रमेशला किती द्यायचे?');
    expect(q1.status).toBe(200);
    expect(q1.fullText).toContain('72,500');
    expect(q1.events.some((e) => e.event === 'tool' && e.data.name === 'getPartnerBalance')).toBe(
      true
    );

    // 2. "पीक नफा किती?" -> exact Tomato cycle profit 1,59,000
    const q2 = await postAssistant(baseUrl, ownerToken, 'पीक नफा किती?');
    expect(q2.status).toBe(200);
    expect(q2.fullText).toContain('1,59,000');
    expect(q2.events.some((e) => e.event === 'tool' && e.data.name === 'getCycleProfit')).toBe(
      true
    );

    // 3. "पुढच्या वर्षी काय पेरू?" -> refusal to advise enforced in code
    const q3 = await postAssistant(baseUrl, ownerToken, 'पुढच्या वर्षी काय पेरू?');
    expect(q3.status).toBe(200);
    expect(q3.fullText).toContain('तज्ज्ञ');
    expect(q3.fullText).not.toContain('युरीया');

    // Audit rows log question & tools_called, NEVER the full answer
    const audits = await AuditLog.find({
      farm_id: ownerFarmId,
      action: 'ASSISTANT_ASK'
    })
      .sort({ created_at: -1 })
      .limit(3)
      .lean();
    expect(audits).toHaveLength(3);
    for (const a of audits) {
      const afterObj = (a.after ?? {}) as Record<string, unknown>;
      expect(typeof afterObj.question).toBe('string');
      expect(Array.isArray(afterObj.tools_called)).toBe(true);
      expect(afterObj.answer).toBeUndefined();
    }
  });

  it('exposes all 15 farm-scoped tools, enforces numeric grounding and <3 sentence cap', async () => {
    expect(ASSISTANT_TOOLS.map((t) => t.name)).toEqual([
      'getPartnerBalance',
      'getCycleProfit',
      'getRecentExpenses',
      'getMandiPrice',
      'getReceivables',
      'getPlotList',
      'getWorkerList',
      'getAttendanceSummary',
      'getSprayHistory',
      'getCreditProfile',
      'getYieldEstimate',
      'getPlanUsage',
      'getUpcomingReminders',
      'addExpense',
      'recordSale'
    ]);

    const prompt = buildAssistantSystemPrompt('mr', 'Baleshwar Farm');
    expect(prompt).toContain('Marathi');
    expect(prompt).toContain('under 3 sentences');

    // Hallucinated number with no tool backing must be replaced with no-data message
    const hallucinated = verifyAndFinalizeAssistantAnswer({
      question: 'खर्च किती झाला?',
      rawAnswer: 'तुमचा एकूण खर्च ₹9,87,654 झाला आहे.',
      language: 'mr',
      toolResults: []
    });
    expect(hallucinated.outcome).toBe('ungrounded_number');
    expect(hallucinated.answer).toContain('उपलब्ध नाही');

    // More than 2 sentences trimmed cleanly to 2 sentences
    const longRes = verifyAndFinalizeAssistantAnswer({
      question: 'खर्च सांगा',
      rawAnswer: 'Sentence one. Sentence two. Sentence three should be cut.',
      language: 'en',
      toolResults: []
    });
    expect(longRes.answer).toBe('Sentence one. Sentence two.');

    // Partner & cross-farm isolation + getRecentExpenses, getMandiPrice, getReceivables
    setAssistantProviderExecutorForTest(async ({ executeTool }) => {
      const [exp, mandi, recv] = await Promise.all([
        executeTool('getRecentExpenses', { days: 30 }),
        executeTool('getMandiPrice', { commodity: 'Tomato' }),
        executeTool('getReceivables', { overdue_only: true })
      ]);
      return `Expenses ${(exp as { formatted_total: string }).formatted_total}, Tomato ${(mandi as { prices: Array<{ formatted_modal: string }> }).prices[0]?.formatted_modal}, Receivables ${(recv as { formatted_total: string }).formatted_total}.`;
    });

    const partnerRes = await postAssistant(baseUrl, partnerToken, 'Summary of records');
    expect(partnerRes.status).toBe(200);
    expect(partnerRes.fullText).toContain('41,000');
    expect(partnerRes.fullText).toContain('2,400');
    expect(partnerRes.fullText).toContain('2,00,000');

    // Farm B must never see Farm A's Tomato cycle or Ramesh balance
    setAssistantProviderExecutorForTest(async ({ executeTool }) => {
      const bal = await executeTool('getPartnerBalance', {});
      const cyc = await executeTool('getCycleProfit', {});
      const balSerialized = JSON.stringify(bal);
      const cycSerialized = JSON.stringify(cyc);
      expect(balSerialized).not.toContain('Ramesh Patil');
      expect(cycSerialized).not.toContain('1,59,000');
      return 'Farm B check complete.';
    });
    const farmBRes = await postAssistant(baseUrl, secondOwnerToken, 'Check balance');
    expect(farmBRes.status).toBe(200);
    expect(farmBRes.fullText).toBe('Farm B check complete.');
  });

  it('enforces rate limit of 20 questions per hour per user and returns 429 on 21st question', async () => {
    setAssistantProviderExecutorForTest(async () => 'तुमचा हिशोब तयार आहे.');

    for (let i = 1; i <= 20; i += 1) {
      const r = await postAssistant(baseUrl, rateTestOwnerToken, `Question ${i}`);
      expect(r.status).toBe(200);
    }

    const r21 = await postAssistant(baseUrl, rateTestOwnerToken, 'Question 21');
    expect(r21.status).toBe(429);
    expect((r21.jsonBody?.error as { code?: string })?.code).toBe('RATE_LIMITED');
  });

  it('executes new read tools, restricts worker list from partners, and proposes addExpense/recordSale without writing directly', async () => {
    // 1. Exchange using new read tool getPlotList + getPlanUsage + getUpcomingReminders + getSprayHistory + getCreditProfile + getYieldEstimate + getAttendanceSummary + getWorkerList
    setAssistantProviderExecutorForTest(async ({ executeTool }) => {
      const [plots, workers, attendance, sprays, credit, yieldEst, planUsage, reminders] =
        await Promise.all([
          executeTool('getPlotList', {}),
          executeTool('getWorkerList', {}),
          executeTool('getAttendanceSummary', { days: 30 }),
          executeTool('getSprayHistory', {}),
          executeTool('getCreditProfile', {}),
          executeTool('getYieldEstimate', {}),
          executeTool('getPlanUsage', {}),
          executeTool('getUpcomingReminders', {})
        ]);
      expect((plots as { plot_count: number }).plot_count).toBeGreaterThanOrEqual(1);
      expect((workers as { allowed: boolean }).allowed).toBe(true);
      expect(typeof (attendance as { total_records: number }).total_records).toBe('number');
      expect(typeof (sprays as { spray_count: number }).spray_count).toBe('number');
      expect((credit as { allowed: boolean }).allowed).toBe(true);
      expect(yieldEst).toHaveProperty('estimates');
      expect((planUsage as { found: boolean; plan: string }).found).toBe(true);
      expect(reminders).toHaveProperty('overdue_receivables_count');
      return `You have ${(plots as { plot_count: number }).plot_count} plot on the ${(planUsage as { plan: string }).plan} plan.`;
    });

    const newToolsRes = await postAssistant(
      baseUrl,
      ownerToken,
      'Give me a complete farm operations overview'
    );
    expect(newToolsRes.status).toBe(200);
    expect(newToolsRes.events.some((e) => e.event === 'tool' && e.data.name === 'getPlotList')).toBe(
      true
    );
    expect(newToolsRes.fullText).toContain('pro');

    // Partner must NOT read worker list or credit profile
    setAssistantProviderExecutorForTest(async ({ executeTool }) => {
      const [wRes, cRes] = await Promise.all([
        executeTool('getWorkerList', {}),
        executeTool('getCreditProfile', {})
      ]);
      expect((wRes as { allowed: boolean }).allowed).toBe(false);
      expect((cRes as { allowed: boolean }).allowed).toBe(false);
      return 'Restricted worker and credit details cannot be accessed.';
    });
    const partnerGuardRes = await postAssistant(baseUrl, partnerToken, 'Show worker list');
    expect(partnerGuardRes.status).toBe(200);

    // 2. Write proposal flow: addExpense & recordSale emit proposal events WITHOUT writing to DB
    const expenseCountBefore = await Expense.countDocuments({ farm_id: ownerFarmId });
    const saleCountBefore = await Sale.countDocuments({ farm_id: ownerFarmId });

    setAssistantProviderExecutorForTest(async ({ executeTool }) => {
      const proposed = await executeTool('addExpense', {
        amount_rupees: 2500,
        category_name: 'Fertilizer',
        description: 'Urea bags'
      });
      expect((proposed as { saved: boolean }).saved).toBe(false);
      expect((proposed as { requires_user_confirmation: boolean }).requires_user_confirmation).toBe(
        true
      );
      return 'Prepared a ₹2,500 expense draft for Urea bags. Please review and confirm to save.';
    });

    const propExpRes = await postAssistant(baseUrl, ownerToken, 'Add fertilizer expense 2500 urea bags');
    expect(propExpRes.status).toBe(200);
    const propEvent = propExpRes.events.find((e) => e.event === 'proposal');
    expect(propEvent).toBeDefined();
    expect((propEvent?.data.proposal as { action: string; draft: { amount_rupees: number } }).action).toBe(
      'addExpense'
    );
    expect(
      (propEvent?.data.proposal as { action: string; draft: { amount_rupees: number } }).draft
        .amount_rupees
    ).toBe(2500);

    setAssistantProviderExecutorForTest(async ({ executeTool }) => {
      const proposed = await executeTool('recordSale', {
        quantity: 200,
        unit: 'kg',
        rate_rupees: 35,
        buyer_name: 'Manchar Trader'
      });
      expect((proposed as { saved: boolean }).saved).toBe(false);
      return 'Prepared a sale draft for 200 kg at ₹35/kg. Please review and confirm.';
    });
    const propSaleRes = await postAssistant(baseUrl, ownerToken, 'Record sale 200 kg at 35');
    expect(propSaleRes.status).toBe(200);
    const salePropEvent = propSaleRes.events.find((e) => e.event === 'proposal');
    expect((salePropEvent?.data.proposal as { action: string }).action).toBe('recordSale');

    // Confirm DB was untouched by the AI tool proposals
    expect(await Expense.countDocuments({ farm_id: ownerFarmId })).toBe(expenseCountBefore);
    expect(await Sale.countDocuments({ farm_id: ownerFarmId })).toBe(saleCountBefore);
  });

  it('matches common English phrasings to partner_balance, receivables, and expenses_recent locally', async () => {
    const mPartner = matchAssistantRuleIntent('how much is owed to the partner');
    expect(mPartner?.intent).toBe('partner_balance');
    expect(mPartner?.toolName).toBe('getPartnerBalance');

    const mReceivables = matchAssistantRuleIntent('who owes me money');
    expect(mReceivables?.intent).toBe('receivables');
    expect(mReceivables?.toolName).toBe('getReceivables');

    const mSpendWeek = matchAssistantRuleIntent('what did I spend this week');
    expect(mSpendWeek?.intent).toBe('expenses_recent');
    expect(mSpendWeek?.toolName).toBe('getRecentExpenses');
    expect(mSpendWeek?.periodKey).toBe('week');

    const r1 = await postAssistant(baseUrl, ownerToken, 'how much is owed to the partner');
    expect(r1.status).toBe(200);
    expect(r1.fullText).toContain('72,500');
  });

  it('falls back to rule suggestions and logs warn with status code and model name when LLM upstream returns 404', async () => {
    const failingServer = http.createServer((_req, res) => {
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ error: { code: 404, message: 'models/gemini-1.5-flash is not found' } }));
    });
    await new Promise<void>((resolve) => failingServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = failingServer.address();
    const failUrl = typeof addr === 'object' && addr ? `http://127.0.0.1:${addr.port}` : '';

    const prevProvider = process.env.ASSISTANT_PROVIDER;
    const prevModel = process.env.ASSISTANT_MODEL;
    const prevBase = process.env.ASSISTANT_BASE_URL;
    const prevKey = process.env.ASSISTANT_API_KEY;
    setAssistantProviderExecutorForTest(null);
    process.env.ASSISTANT_API_KEY = 'broken-gemini-key';
    process.env.ASSISTANT_PROVIDER = 'gemini';
    process.env.ASSISTANT_MODEL = 'gemini-1.5-flash';
    process.env.ASSISTANT_BASE_URL = failUrl;

    const warnSpy = vi.spyOn(logger, 'warn');

    try {
      const res = await postAssistant(baseUrl, ownerToken, 'Tell me a weather forecast story');
      expect(res.status).toBe(200);
      expect(res.events.some((e) => e.event === 'error')).toBe(false);
      expect(res.fullText).toContain('मी या प्रश्नांची उत्तरे देऊ शकतो:');
      expect(res.fullText).not.toContain('404');
      expect(res.fullText).not.toContain('Request failed');

      const doneEv = res.events.find((e) => e.event === 'done');
      expect(doneEv?.data.outcome).toBe('fallback_suggestions');

      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status_code: 404,
          model: 'gemini-1.5-flash',
          provider: 'gemini'
        }),
        'Assistant LLM upstream failure; falling back to rule suggestions'
      );
    } finally {
      warnSpy.mockRestore();
      process.env.ASSISTANT_PROVIDER = prevProvider ?? 'openai';
      process.env.ASSISTANT_MODEL = prevModel ?? '';
      process.env.ASSISTANT_BASE_URL = prevBase ?? '';
      process.env.ASSISTANT_API_KEY = prevKey ?? 'test-assistant-key';
      await new Promise<void>((resolve) => failingServer.close(() => resolve()));
    }
  });
});
