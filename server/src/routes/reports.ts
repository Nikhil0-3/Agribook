import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { parseReportLang } from '../config/reportLabels.js';
import User from '../db/models/User.js';
import { getScope } from '../db/scope.js';
import { authenticate, requireAnyCapability } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import {
  generateAllOrchardsPdfBuffer,
  generateBankIncomePdfBuffer,
  generateBulkCyclesPdfBuffer,
  generateCycleBankIncomePdfBuffer,
  generateCyclePnlPdfBuffer,
  generateInsuranceClaimPdfBuffer,
  generateOrchardPdfBuffer,
  generatePartnerStatementPdfBuffer,
  generateReceivablesPdfBuffer,
  generateSeasonComparisonPdfBuffer,
  generateSettlementReceiptPdfBuffer,
  generateWorkerStatementPdfBuffer
} from '../services/pdf.service.js';
import {
  renderAllOrchardsPrintHtml,
  renderBankIncomePrintHtml,
  renderBulkCyclesPrintHtml,
  renderCycleBankIncomePrintHtml,
  renderCyclePnlPrintHtml,
  renderInsuranceClaimPrintHtml,
  renderOrchardPrintHtml,
  renderPartnerStatementPrintHtml,
  renderReceivablesPrintHtml,
  renderSeasonComparisonPrintHtml,
  renderSettlementReceiptPrintHtml,
  renderWorkerStatementPrintHtml
} from '../services/printView.service.js';
import {
  allOrchardsReport,
  bankIncomeStatement,
  bulkAllCyclesReport,
  cashflow,
  categorySpend,
  cycleBankIncomeStatement,
  cyclePnl,
  insuranceClaimReport,
  labourByEmployer,
  orchardReport,
  partnerStatement,
  receivablesReport,
  seasonComparisonReport,
  settlementReceipt,
  verifyStatementByHash,
  workerStatement
} from '../services/report.service.js';
import { compareCyclePrices } from '../services/sale.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { fail, ok } from '../utils/respond.js';

const router = Router();

// Public QR verification endpoint (before authenticate)
router.get(
  '/verify/:hash',
  asyncHandler(async (req, res) => {
    const result = await verifyStatementByHash(String(req.params.hash ?? ''));
    if (!result.verified) {
      fail(res, 404, 'VERIFICATION_NOT_FOUND', result.status);
      return;
    }
    ok(res, result);
  })
);

router.use(authenticate);

function queryStr(req: Request, key: string): string | undefined {
  const raw = req.query[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function sendPdf(
  res: Response,
  pdfBuffer: Buffer,
  filename: string,
  download: boolean
): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${download ? 'attachment' : 'inline'}; filename="${safeName}"`
  );
  res.setHeader('Content-Length', String(pdfBuffer.length));
  res.send(pdfBuffer);
}

function sendPrintHtml(res: Response, html: string): void {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(html);
}

function buildQuerySuffix(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) search.set(k, v);
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

async function resolveEnglishNumerals(req: Request): Promise<boolean> {
  const param = queryStr(req, 'english_numerals');
  if (param === '1' || param === 'true') return true;
  if (param === '0' || param === 'false') return false;
  try {
    const scope = getScope(req);
    if (scope.userId) {
      const user = await User.findById(scope.userId).select('use_english_numerals').lean();
      if (user?.use_english_numerals) return true;
    }
  } catch {
    // Share-link context without regular user scope
  }
  return false;
}

async function resolveRequestLang(req: Request): Promise<'en' | 'mr' | 'hi'> {
  const param = queryStr(req, 'lang');
  if (param === 'en' || param === 'mr' || param === 'hi') {
    return parseReportLang(param);
  }
  try {
    const scope = getScope(req);
    if (scope.userId) {
      const user = await User.findById(scope.userId).select('language').lean();
      if (user?.language) return parseReportLang(user.language);
    }
  } catch {
    // Share-link context without regular user scope
  }
  return 'en';
}

function throwPrintOnlyUnavailable(lang: 'mr' | 'hi', printUrl: string, printHtmlUrl: string): never {
  const langName = lang === 'hi' ? 'Hindi' : 'Marathi';
  throw new AppError(
    409,
    'PDF_NOT_AVAILABLE_IN_LANGUAGE',
    `Server-side PDF generation is available in English only. Use the print-ready HTML view to print or save as PDF in ${langName}.`,
    {
      language: lang,
      print_url: printUrl,
      print_html_url: printHtmlUrl
    }
  );
}

async function auditPdfGeneration(
  req: Request,
  documentType:
    | 'cycle_pnl'
    | 'partner_statement'
    | 'settlement_receipt'
    | 'worker_statement'
    | 'receivables'
    | 'orchard'
    | 'orchards'
    | 'bank_income'
    | 'insurance_claim'
    | 'season_comparison'
    | 'bulk_cycles',
  entityId: string,
  meta: Record<string, unknown>
): Promise<void> {
  const scope = getScope(req);
  if (!scope.farmId) return;
  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: 'GENERATE_REPORT_PDF',
    entity: 'reports',
    entityId,
    after: {
      document_type: documentType,
      entity_id: entityId,
      ...meta
    },
    source: scope.role === 'partner' ? 'partner' : 'farmer',
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });
}

router.get(
  '/price-compare',
  requireAnyCapability('report.read', 'sale.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const comparison = await compareCyclePrices(req, cycleId);
    ok(res, comparison);
  })
);

router.get(
  '/orchard.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await orchardReport(req, cycleId);
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        `/cycles/${cycleId}?tab=years`,
        `/api/v1/reports/orchard/print${buildQuerySuffix({ cycle_id: cycleId, lang, labels })}`
      );
    }
    const pdfBuffer = await generateOrchardPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'orchard', cycleId, { lang });
    sendPdf(res, pdfBuffer, `orchard-${cycleId}.pdf`, download);
  })
);

router.get(
  '/orchard/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await orchardReport(req, cycleId);
    await auditPdfGeneration(req, 'orchard', cycleId, { lang, format: 'html_print' });
    sendPrintHtml(res, renderOrchardPrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/orchards.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const payload = await allOrchardsReport(req);
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        '/reports',
        `/api/v1/reports/orchards/print${buildQuerySuffix({ lang, labels })}`
      );
    }
    const pdfBuffer = await generateAllOrchardsPdfBuffer(payload, lang, labels);
    await auditPdfGeneration(req, 'orchards', scope.farmId ?? 'farm', { lang });
    sendPdf(res, pdfBuffer, 'orchards-summary.pdf', download);
  })
);

router.get(
  '/orchards/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const payload = await allOrchardsReport(req);
    await auditPdfGeneration(req, 'orchards', scope.farmId ?? 'farm', {
      lang,
      format: 'html_print'
    });
    sendPrintHtml(res, renderAllOrchardsPrintHtml(payload, lang, labels, englishNumerals));
  })
);

router.get(
  '/cycle/:id.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await cyclePnl(req, cycleId);
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        `/reports/cycles/${cycleId}`,
        `/api/v1/reports/cycle/${cycleId}/print${buildQuerySuffix({ lang, labels })}`
      );
    }
    const pdfBuffer = await generateCyclePnlPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'cycle_pnl', cycleId, { lang });
    sendPdf(res, pdfBuffer, `cycle-pnl-${cycleId}.pdf`, download);
  })
);

router.get(
  '/cycle/:id/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await cyclePnl(req, cycleId);
    await auditPdfGeneration(req, 'cycle_pnl', cycleId, { lang, format: 'html_print' });
    sendPrintHtml(res, renderCyclePnlPrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/cycle/:id',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const report = await cyclePnl(req, String(req.params.id ?? ''));
    ok(res, report);
  })
);

router.get(
  '/partner/:id.pdf',
  requireAnyCapability('report.read', 'partnership.read'),
  asyncHandler(async (req, res) => {
    const partnershipId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang);
    const from = queryStr(req, 'from');
    const to = queryStr(req, 'to');
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await partnerStatement(req, partnershipId, { from, to });
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        `/statements/partner/${partnershipId}${buildQuerySuffix({ from, to })}`,
        `/api/v1/reports/partner/${partnershipId}/print${buildQuerySuffix({ lang, from, to, labels })}`
      );
    }
    const pdfBuffer = await generatePartnerStatementPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'partner_statement', partnershipId, {
      lang,
      from: from ?? null,
      to: to ?? null
    });
    sendPdf(res, pdfBuffer, `partner-statement-${partnershipId}.pdf`, download);
  })
);

router.get(
  '/partner/:id/print',
  requireAnyCapability('report.read', 'partnership.read'),
  asyncHandler(async (req, res) => {
    const partnershipId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const from = queryStr(req, 'from');
    const to = queryStr(req, 'to');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await partnerStatement(req, partnershipId, { from, to });
    await auditPdfGeneration(req, 'partner_statement', partnershipId, {
      lang,
      from: from ?? null,
      to: to ?? null,
      format: 'html_print'
    });
    sendPrintHtml(res, await renderPartnerStatementPrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/partner/:id',
  requireAnyCapability('report.read', 'partnership.read'),
  asyncHandler(async (req, res) => {
    const report = await partnerStatement(req, String(req.params.id ?? ''), {
      from: queryStr(req, 'from'),
      to: queryStr(req, 'to')
    });
    ok(res, report);
  })
);

router.get(
  '/worker/:id.pdf',
  requireAnyCapability('report.read', 'worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    if (getScope(req).role === 'partner') {
      throw new AppError(403, 'FORBIDDEN', 'Partners cannot access worker statements or advances');
    }
    const workerId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang);
    const from = queryStr(req, 'from');
    const to = queryStr(req, 'to');
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await workerStatement(req, workerId, { from, to });
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        `/workers/${workerId}/statement${buildQuerySuffix({ from, to })}`,
        `/api/v1/reports/worker/${workerId}/print${buildQuerySuffix({ lang, from, to, labels })}`
      );
    }
    const pdfBuffer = await generateWorkerStatementPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'worker_statement', workerId, {
      lang,
      from: from ?? null,
      to: to ?? null
    });
    sendPdf(res, pdfBuffer, `worker-statement-${workerId}.pdf`, download);
  })
);

router.get(
  '/worker/:id/print',
  requireAnyCapability('report.read', 'worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    if (getScope(req).role === 'partner') {
      throw new AppError(403, 'FORBIDDEN', 'Partners cannot access worker statements or advances');
    }
    const workerId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const from = queryStr(req, 'from');
    const to = queryStr(req, 'to');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await workerStatement(req, workerId, { from, to });
    await auditPdfGeneration(req, 'worker_statement', workerId, {
      lang,
      from: from ?? null,
      to: to ?? null,
      format: 'html_print'
    });
    sendPrintHtml(res, renderWorkerStatementPrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/worker/:id',
  requireAnyCapability('report.read', 'worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    if (getScope(req).role === 'partner') {
      throw new AppError(403, 'FORBIDDEN', 'Partners cannot access worker statements or advances');
    }
    const report = await workerStatement(req, String(req.params.id ?? ''), {
      from: queryStr(req, 'from'),
      to: queryStr(req, 'to')
    });
    ok(res, report);
  })
);

router.get(
  '/cashflow',
  requireAnyCapability('report.read'),
  asyncHandler(async (req, res) => {
    const report = await cashflow(req, {
      from: queryStr(req, 'from'),
      to: queryStr(req, 'to')
    });
    ok(res, report);
  })
);

router.get(
  '/receivables.pdf',
  requireAnyCapability('report.read', 'sale.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await receivablesReport(req);
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        '/receivables',
        `/api/v1/reports/receivables/print${buildQuerySuffix({ lang, labels })}`
      );
    }
    const pdfBuffer = await generateReceivablesPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'receivables', scope.farmId ?? 'farm', { lang });
    sendPdf(res, pdfBuffer, `receivables-ageing.pdf`, download);
  })
);

router.get(
  '/receivables/print',
  requireAnyCapability('report.read', 'sale.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await receivablesReport(req);
    await auditPdfGeneration(req, 'receivables', scope.farmId ?? 'farm', {
      lang,
      format: 'html_print'
    });
    sendPrintHtml(res, renderReceivablesPrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/receivables',
  requireAnyCapability('report.read', 'sale.read'),
  asyncHandler(async (req, res) => {
    const report = await receivablesReport(req);
    ok(res, report);
  })
);

router.get(
  '/category-spend',
  requireAnyCapability('report.read', 'expense.read'),
  asyncHandler(async (req, res) => {
    const report = await categorySpend(req, { season: queryStr(req, 'season') });
    ok(res, report);
  })
);

router.get(
  '/labour-by-employer',
  requireAnyCapability('report.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const report = await labourByEmployer(req, cycleId);
    ok(res, report);
  })
);

const shareLinkSchema = z.object({
  type: z.enum(['cycle', 'partner', 'worker', 'receivables', 'orchard']),
  entity_id: z.string().trim().optional(),
  lang: z.enum(['en', 'mr', 'hi']).optional().default('en'),
  from: z.string().trim().optional(),
  to: z.string().trim().optional()
});

router.post(
  '/share-link',
  requireAnyCapability('report.read', 'cycle.read', 'partnership.read', 'worker.read', 'sale.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = shareLinkSchema.parse(req.body);
    const usePrint = body.lang === 'mr' || body.lang === 'hi';

    let targetPath = '';
    const extraQuery: Record<string, string> = {};

    if (body.type === 'receivables') {
      await receivablesReport(req);
      targetPath = usePrint ? '/api/v1/reports/receivables/print' : '/api/v1/reports/receivables.pdf';
    } else {
      if (!body.entity_id) {
        throw new AppError(400, 'VALIDATION_FAILED', 'entity_id is required for this report type', {
          entity_id: 'entity_id is required'
        });
      }
      if (body.type === 'cycle') {
        await cyclePnl(req, body.entity_id);
        targetPath = usePrint
          ? `/api/v1/reports/cycle/${body.entity_id}/print`
          : `/api/v1/reports/cycle/${body.entity_id}.pdf`;
      } else if (body.type === 'orchard') {
        await orchardReport(req, body.entity_id);
        targetPath = usePrint ? '/api/v1/reports/orchard/print' : '/api/v1/reports/orchard.pdf';
        extraQuery.cycle_id = body.entity_id;
      } else if (body.type === 'partner') {
        await partnerStatement(req, body.entity_id, { from: body.from, to: body.to });
        targetPath = usePrint
          ? `/api/v1/reports/partner/${body.entity_id}/print`
          : `/api/v1/reports/partner/${body.entity_id}.pdf`;
      } else {
        await workerStatement(req, body.entity_id, { from: body.from, to: body.to });
        targetPath = usePrint
          ? `/api/v1/reports/worker/${body.entity_id}/print`
          : `/api/v1/reports/worker/${body.entity_id}.pdf`;
      }
    }

    const shareToken = jwt.sign(
      {
        id: scope.userId,
        phone: scope.role,
        role: scope.role,
        purpose: 'report_share',
        allowed_path: targetPath
      },
      env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(extraQuery)) {
      params.set(k, v);
    }
    params.set('lang', body.lang);
    if (body.from) params.set('from', body.from);
    if (body.to) params.set('to', body.to);
    params.set('share_token', shareToken);

    ok(res, {
      path: `${targetPath}?${params.toString()}`,
      share_token: shareToken,
      expires_in_days: 7
    });
  })
);

router.get(
  '/settlement-receipt/:partnershipId/pdf',
  requireAnyCapability('report.read', 'partnership.read'),
  asyncHandler(async (req, res) => {
    const partnershipId = String(req.params.partnershipId ?? '');
    const settlementId = queryStr(req, 'settlement_id');
    const lang = await resolveRequestLang(req);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const receipt = await settlementReceipt(req, partnershipId, settlementId, lang);
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        `/partnerships/${partnershipId}/statement`,
        `/api/v1/reports/settlement-receipt/${partnershipId}/print${buildQuerySuffix({
          lang,
          settlement_id: settlementId,
          labels
        })}`
      );
    }

    const pdfBuffer = await generateSettlementReceiptPdfBuffer(receipt, lang, labels);
    await auditPdfGeneration(req, 'settlement_receipt', partnershipId, {
      lang,
      settlement_id: receipt.receipt_id
    });
    sendPdf(res, pdfBuffer, `settlement-receipt-${partnershipId}.pdf`, download);
  })
);

router.get(
  '/settlement-receipt/:partnershipId/print',
  requireAnyCapability('report.read', 'partnership.read'),
  asyncHandler(async (req, res) => {
    const partnershipId = String(req.params.partnershipId ?? '');
    const settlementId = queryStr(req, 'settlement_id');
    const lang = await resolveRequestLang(req);
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);

    const receipt = await settlementReceipt(req, partnershipId, settlementId, lang);
    await auditPdfGeneration(req, 'settlement_receipt', partnershipId, {
      lang,
      settlement_id: receipt.receipt_id,
      format: 'html_print'
    });
    sendPrintHtml(res, renderSettlementReceiptPrintHtml(receipt, lang, labels, englishNumerals));
  })
);

router.get(
  '/bank-income.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const cropYearRaw = queryStr(req, 'crop_year');
    const cropYear = cropYearRaw ? Number(cropYearRaw) : undefined;
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await bankIncomeStatement(req, { crop_year: cropYear });
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        '/reports',
        `/api/v1/reports/bank-income/print${buildQuerySuffix({ crop_year: String(report.crop_year), lang, labels })}`
      );
    }
    const pdfBuffer = await generateBankIncomePdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'bank_income', scope.farmId ?? 'farm', {
      lang,
      crop_year: report.crop_year
    });
    sendPdf(res, pdfBuffer, `bank-income-${report.crop_year}.pdf`, download);
  })
);

router.get(
  '/bank-income/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const cropYearRaw = queryStr(req, 'crop_year');
    const cropYear = cropYearRaw ? Number(cropYearRaw) : undefined;
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await bankIncomeStatement(req, { crop_year: cropYear });
    await auditPdfGeneration(req, 'bank_income', scope.farmId ?? 'farm', {
      lang,
      crop_year: report.crop_year,
      format: 'html_print'
    });
    sendPrintHtml(res, renderBankIncomePrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/bank-income/:cycleId/pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.cycleId ?? '');
    const cropYearRaw = queryStr(req, 'crop_year');
    const cropYear = cropYearRaw ? Number(cropYearRaw) : undefined;
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await cycleBankIncomeStatement(req, cycleId, { crop_year: cropYear, lang });
    const pdfBuffer = await generateCycleBankIncomePdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'bank_income', cycleId, {
      lang,
      crop_year: report.crop_year
    });
    sendPdf(res, pdfBuffer, `bank-income-${cycleId}-${report.crop_year}.pdf`, download);
  })
);

router.get(
  '/bank-income/:cycleId/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.cycleId ?? '');
    const cropYearRaw = queryStr(req, 'crop_year');
    const cropYear = cropYearRaw ? Number(cropYearRaw) : undefined;
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await cycleBankIncomeStatement(req, cycleId, { crop_year: cropYear, lang });
    await auditPdfGeneration(req, 'bank_income', cycleId, {
      lang,
      crop_year: report.crop_year,
      format: 'html_print'
    });
    const html = await renderCycleBankIncomePrintHtml(report, lang, labels, englishNumerals);
    sendPrintHtml(res, html);
  })
);

router.get(
  '/bank-income/:cycleId',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.cycleId ?? '');
    const cropYearRaw = queryStr(req, 'crop_year');
    const cropYear = cropYearRaw ? Number(cropYearRaw) : undefined;
    const lang = parseReportLang(req.query.lang);
    const report = await cycleBankIncomeStatement(req, cycleId, { crop_year: cropYear, lang });
    ok(res, report);
  })
);

router.get(
  '/bank-income',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cropYearRaw = queryStr(req, 'crop_year');
    const cropYear = cropYearRaw ? Number(cropYearRaw) : undefined;
    const report = await bankIncomeStatement(req, { crop_year: cropYear });
    ok(res, report);
  })
);

router.get(
  '/insurance-claim/:cycleId/pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.cycleId ?? '');
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';
    const report = await insuranceClaimReport(req, {
      cycle_id: cycleId,
      damage_description: queryStr(req, 'damage_description'),
      damage_date: queryStr(req, 'damage_date'),
      expected_yield_kg: queryStr(req, 'expected_yield_kg') ? Number(queryStr(req, 'expected_yield_kg')) : undefined,
      expected_revenue_paise: queryStr(req, 'expected_revenue_paise')
        ? Number(queryStr(req, 'expected_revenue_paise'))
        : undefined
    });
    const pdfBuffer = await generateInsuranceClaimPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'insurance_claim', cycleId, { lang });
    sendPdf(res, pdfBuffer, `insurance-claim-${cycleId}.pdf`, download);
  })
);

router.get(
  '/insurance-claim/:cycleId/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = String(req.params.cycleId ?? '');
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await insuranceClaimReport(req, {
      cycle_id: cycleId,
      damage_description: queryStr(req, 'damage_description'),
      damage_date: queryStr(req, 'damage_date'),
      expected_yield_kg: queryStr(req, 'expected_yield_kg') ? Number(queryStr(req, 'expected_yield_kg')) : undefined,
      expected_revenue_paise: queryStr(req, 'expected_revenue_paise')
        ? Number(queryStr(req, 'expected_revenue_paise'))
        : undefined
    });
    await auditPdfGeneration(req, 'insurance_claim', cycleId, { lang, format: 'html_print' });
    const html = await renderInsuranceClaimPrintHtml(report, lang, labels, englishNumerals);
    sendPrintHtml(res, html);
  })
);

router.get(
  '/insurance-claim.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';
    const report = await insuranceClaimReport(req, {
      cycle_id: cycleId,
      damage_description: queryStr(req, 'damage_description'),
      damage_date: queryStr(req, 'damage_date'),
      expected_yield_kg: queryStr(req, 'expected_yield_kg') ? Number(queryStr(req, 'expected_yield_kg')) : undefined,
      expected_revenue_paise: queryStr(req, 'expected_revenue_paise')
        ? Number(queryStr(req, 'expected_revenue_paise'))
        : undefined
    });
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        '/reports',
        `/api/v1/reports/insurance-claim/print${buildQuerySuffix({
          cycle_id: cycleId,
          lang,
          damage_description: queryStr(req, 'damage_description'),
          damage_date: queryStr(req, 'damage_date'),
          expected_revenue_paise: queryStr(req, 'expected_revenue_paise'),
          labels
        })}`
      );
    }
    const pdfBuffer = await generateInsuranceClaimPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'insurance_claim', cycleId, { lang });
    sendPdf(res, pdfBuffer, `insurance-claim-${cycleId}.pdf`, download);
  })
);

router.get(
  '/insurance-claim/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await insuranceClaimReport(req, {
      cycle_id: cycleId,
      damage_description: queryStr(req, 'damage_description'),
      damage_date: queryStr(req, 'damage_date'),
      expected_yield_kg: queryStr(req, 'expected_yield_kg') ? Number(queryStr(req, 'expected_yield_kg')) : undefined,
      expected_revenue_paise: queryStr(req, 'expected_revenue_paise')
        ? Number(queryStr(req, 'expected_revenue_paise'))
        : undefined
    });
    await auditPdfGeneration(req, 'insurance_claim', cycleId, { lang, format: 'html_print' });
    const html = await renderInsuranceClaimPrintHtml(report, lang, labels, englishNumerals);
    sendPrintHtml(res, html);
  })
);

router.get(
  '/insurance-claim',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const cycleId = queryStr(req, 'cycle_id') ?? '';
    if (!cycleId) {
      throw new AppError(400, 'VALIDATION_FAILED', 'cycle_id query parameter is required', {
        cycle_id: 'cycle_id is required'
      });
    }
    const report = await insuranceClaimReport(req, {
      cycle_id: cycleId,
      damage_description: queryStr(req, 'damage_description'),
      damage_date: queryStr(req, 'damage_date'),
      expected_yield_kg: queryStr(req, 'expected_yield_kg') ? Number(queryStr(req, 'expected_yield_kg')) : undefined,
      expected_revenue_paise: queryStr(req, 'expected_revenue_paise')
        ? Number(queryStr(req, 'expected_revenue_paise'))
        : undefined
    });
    ok(res, report);
  })
);

router.get(
  '/season-comparison.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';
    const report = await seasonComparisonReport(req, {
      plot_id: queryStr(req, 'plot_id'),
      crop_name: queryStr(req, 'crop_name'),
      year_a: queryStr(req, 'year_a') ? Number(queryStr(req, 'year_a')) : undefined,
      year_b: queryStr(req, 'year_b') ? Number(queryStr(req, 'year_b')) : undefined
    });
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        '/reports',
        `/api/v1/reports/season-comparison/print${buildQuerySuffix({
          plot_id: report.plot_id ?? undefined,
          crop_name: report.crop_name,
          year_a: String(report.year_a),
          year_b: String(report.year_b),
          lang,
          labels
        })}`
      );
    }
    const pdfBuffer = await generateSeasonComparisonPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'season_comparison', scope.farmId ?? 'farm', { lang });
    sendPdf(res, pdfBuffer, `season-comparison-${report.year_a}-vs-${report.year_b}.pdf`, download);
  })
);

router.get(
  '/season-comparison/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const report = await seasonComparisonReport(req, {
      plot_id: queryStr(req, 'plot_id'),
      crop_name: queryStr(req, 'crop_name'),
      year_a: queryStr(req, 'year_a') ? Number(queryStr(req, 'year_a')) : undefined,
      year_b: queryStr(req, 'year_b') ? Number(queryStr(req, 'year_b')) : undefined
    });
    await auditPdfGeneration(req, 'season_comparison', scope.farmId ?? 'farm', {
      lang,
      format: 'html_print'
    });
    sendPrintHtml(res, renderSeasonComparisonPrintHtml(report, lang, labels, englishNumerals));
  })
);

router.get(
  '/season-comparison',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const report = await seasonComparisonReport(req, {
      plot_id: queryStr(req, 'plot_id'),
      crop_name: queryStr(req, 'crop_name'),
      year_a: queryStr(req, 'year_a') ? Number(queryStr(req, 'year_a')) : undefined,
      year_b: queryStr(req, 'year_b') ? Number(queryStr(req, 'year_b')) : undefined
    });
    ok(res, report);
  })
);

router.get(
  '/bulk-cycles.pdf',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang);
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const payload = await bulkAllCyclesReport(req);
    if (lang === 'mr' || lang === 'hi') {
      throwPrintOnlyUnavailable(
        lang,
        '/reports',
        `/api/v1/reports/bulk-cycles/print${buildQuerySuffix({ lang, labels })}`
      );
    }
    const pdfBuffer = await generateBulkCyclesPdfBuffer(payload, lang, labels);
    await auditPdfGeneration(req, 'bulk_cycles', scope.farmId ?? 'farm', {
      lang,
      cycles_count: payload.cycles.length
    });
    sendPdf(res, pdfBuffer, 'all-crop-cycles-dossier.pdf', download);
  })
);

router.get(
  '/bulk-cycles/print',
  requireAnyCapability('report.read', 'cycle.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const lang = parseReportLang(req.query.lang ?? 'mr');
    const labels = queryStr(req, 'labels');
    const englishNumerals = await resolveEnglishNumerals(req);
    const payload = await bulkAllCyclesReport(req);
    await auditPdfGeneration(req, 'bulk_cycles', scope.farmId ?? 'farm', {
      lang,
      cycles_count: payload.cycles.length,
      format: 'html_print'
    });
    sendPrintHtml(res, renderBulkCyclesPrintHtml(payload, lang, labels, englishNumerals));
  })
);

export default router;
