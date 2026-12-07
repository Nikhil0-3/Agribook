import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { parseReportLang } from '../config/reportLabels.js';
import { getScope } from '../db/scope.js';
import { authenticate, requireAnyCapability } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import {
  generateAllOrchardsPdfBuffer,
  generateCyclePnlPdfBuffer,
  generateOrchardPdfBuffer,
  generatePartnerStatementPdfBuffer,
  generateReceivablesPdfBuffer,
  generateWorkerStatementPdfBuffer
} from '../services/pdf.service.js';
import {
  allOrchardsReport,
  cashflow,
  categorySpend,
  cyclePnl,
  labourByEmployer,
  orchardReport,
  partnerStatement,
  receivablesReport,
  workerStatement
} from '../services/report.service.js';
import { compareCyclePrices } from '../services/sale.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const router = Router();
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

async function auditPdfGeneration(
  req: Request,
  documentType: 'cycle_pnl' | 'partner_statement' | 'worker_statement' | 'receivables' | 'orchard' | 'orchards',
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
    const pdfBuffer = await generateOrchardPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'orchard', cycleId, { lang });
    sendPdf(res, pdfBuffer, `orchard-${cycleId}.pdf`, download);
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
    const pdfBuffer = await generateAllOrchardsPdfBuffer(payload, lang, labels);
    await auditPdfGeneration(req, 'orchards', scope.farmId ?? 'farm', { lang });
    sendPdf(res, pdfBuffer, 'orchards-summary.pdf', download);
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
    const pdfBuffer = await generateCyclePnlPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'cycle_pnl', cycleId, { lang });
    sendPdf(res, pdfBuffer, `cycle-pnl-${cycleId}.pdf`, download);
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
    const workerId = String(req.params.id ?? '');
    const lang = parseReportLang(req.query.lang);
    const from = queryStr(req, 'from');
    const to = queryStr(req, 'to');
    const labels = queryStr(req, 'labels');
    const download = queryStr(req, 'download') === '1';

    const report = await workerStatement(req, workerId, { from, to });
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
  '/worker/:id',
  requireAnyCapability('report.read', 'worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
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
    const pdfBuffer = await generateReceivablesPdfBuffer(report, lang, labels);
    await auditPdfGeneration(req, 'receivables', scope.farmId ?? 'farm', { lang });
    sendPdf(res, pdfBuffer, `receivables-ageing.pdf`, download);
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
  type: z.enum(['cycle', 'partner', 'worker', 'receivables']),
  entity_id: z.string().trim().optional(),
  lang: z.enum(['en', 'mr']).optional().default('en'),
  from: z.string().trim().optional(),
  to: z.string().trim().optional()
});

router.post(
  '/share-link',
  requireAnyCapability('report.read', 'cycle.read', 'partnership.read', 'worker.read', 'sale.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = shareLinkSchema.parse(req.body);

    let pdfPath = '';
    if (body.type === 'receivables') {
      await receivablesReport(req);
      pdfPath = '/api/v1/reports/receivables.pdf';
    } else {
      if (!body.entity_id) {
        throw new AppError(400, 'VALIDATION_FAILED', 'entity_id is required for this report type', {
          entity_id: 'entity_id is required'
        });
      }
      if (body.type === 'cycle') {
        await cyclePnl(req, body.entity_id);
        pdfPath = `/api/v1/reports/cycle/${body.entity_id}.pdf`;
      } else if (body.type === 'partner') {
        await partnerStatement(req, body.entity_id, { from: body.from, to: body.to });
        pdfPath = `/api/v1/reports/partner/${body.entity_id}.pdf`;
      } else {
        await workerStatement(req, body.entity_id, { from: body.from, to: body.to });
        pdfPath = `/api/v1/reports/worker/${body.entity_id}.pdf`;
      }
    }

    const shareToken = jwt.sign(
      {
        id: scope.userId,
        phone: scope.role,
        role: scope.role,
        purpose: 'report_share',
        allowed_path: pdfPath
      },
      env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    const params = new URLSearchParams();
    params.set('lang', body.lang);
    if (body.from) params.set('from', body.from);
    if (body.to) params.set('to', body.to);
    params.set('share_token', shareToken);

    ok(res, {
      path: `${pdfPath}?${params.toString()}`,
      share_token: shareToken,
      expires_in_days: 7
    });
  })
);

export default router;
