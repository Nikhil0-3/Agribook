import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';
import { resolveReportLabels, type ReportLang, type ReportLabels } from '../config/reportLabels.js';
import type {
  CyclePnlReport,
  PartnerStatementReport,
  ReceivablesReportResult,
  WorkerStatementReport
} from './report.service.js';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
// 12mm margin = 12 * 72 / 25.4 ≈ 34.02 pt
const MARGIN_PT = 34;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_PT * 2;
const PAGE_BOTTOM_LIMIT = A4_HEIGHT - 54;

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

function resolveFontPath(filename: string): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '../assets/fonts', filename),
    path.resolve(process.cwd(), 'src/assets/fonts', filename),
    path.resolve(process.cwd(), 'server/src/assets/fonts', filename)
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Missing required PDF font asset: ${filename}`);
}

export function formatPdfMoney(paise: number | null | undefined, lang: ReportLang): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) {
    return '-';
  }
  const rounded = Math.round(paise);
  const absFormatted = inrFormatter.format(Math.abs(rounded) / 100);
  const prefix = lang === 'mr' ? 'रु. ' : 'Rs ';
  return `${rounded < 0 ? '-' : ''}${prefix}${absFormatted}`;
}

export function formatPdfDate(value: Date | string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
}

function isDevanagariChar(ch: string): boolean {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return false;
  return (cp >= 0x0900 && cp <= 0x097f) || cp === 0x20b9; // Devanagari block + ₹
}

interface TextRun {
  text: string;
  deva: boolean;
}

export function splitMixedScriptRuns(text: string): TextRun[] {
  const normalized = text.replace(/\r?\n/g, ' ');
  if (!normalized) return [{ text: '', deva: false }];

  const runs: TextRun[] = [];
  let buf = '';
  let currentDeva: boolean | null = null;

  for (const ch of normalized) {
    const chDeva: boolean = ch === ' ' ? (currentDeva ?? false) : isDevanagariChar(ch);
    if (currentDeva === null || chDeva === currentDeva) {
      currentDeva = chDeva;
      buf += ch;
    } else {
      runs.push({ text: buf, deva: currentDeva });
      buf = ch;
      currentDeva = chDeva;
    }
  }
  if (buf) {
    runs.push({ text: buf, deva: currentDeva ?? false });
  }
  return runs;
}

function createDocContext() {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN_PT, bottom: MARGIN_PT, left: MARGIN_PT, right: MARGIN_PT },
    bufferPages: true,
    info: {
      Producer: 'KrishiOS 2.0',
      Creator: 'KrishiOS 2.0'
    }
  });

  doc.registerFont('Latin', resolveFontPath('NotoSans-Regular.ttf'));
  doc.registerFont('LatinBold', resolveFontPath('NotoSans-Bold.ttf'));
  doc.registerFont('Deva', resolveFontPath('NotoSansDevanagari-Regular.ttf'));
  doc.registerFont('DevaBold', resolveFontPath('NotoSansDevanagari-Bold.ttf'));

  return doc;
}

function fontFor(bold: boolean, deva: boolean): string {
  if (deva) return bold ? 'DevaBold' : 'Deva';
  return bold ? 'LatinBold' : 'Latin';
}

function measureMixedWidth(
  doc: PDFKit.PDFDocument,
  text: string,
  size: number,
  bold: boolean
): number {
  const runs = splitMixedScriptRuns(text);
  let width = 0;
  for (const r of runs) {
    doc.font(fontFor(bold, r.deva)).fontSize(size);
    width += doc.widthOfString(r.text);
  }
  return width;
}

function drawMixedText(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  options: {
    size?: number;
    bold?: boolean;
    color?: string;
    width?: number;
    align?: 'left' | 'right' | 'center';
  } = {}
): number {
  const size = options.size ?? 9;
  const bold = options.bold ?? false;
  const color = options.color ?? '#10201A';
  const align = options.align ?? 'left';
  const boxWidth = options.width ?? CONTENT_WIDTH;

  const runs = splitMixedScriptRuns(text);
  const totalWidth = measureMixedWidth(doc, text, size, bold);

  doc.fillColor(color);

  // When alignment is right/center and single line fits, place exact start X for tabular precision
  if ((align === 'right' || align === 'center') && totalWidth <= boxWidth) {
    const startX =
      align === 'right' ? x + boxWidth - totalWidth : x + (boxWidth - totalWidth) / 2;
    let curX = startX;
    for (const r of runs) {
      doc.font(fontFor(bold, r.deva)).fontSize(size);
      doc.text(r.text, curX, y, { lineBreak: false });
      curX += doc.widthOfString(r.text);
    }
    return doc.currentLineHeight(true);
  }

  // Multi-run wrapping or left-aligned text
  const firstRun = runs[0] ?? { text: '', deva: false };
  doc.font(fontFor(bold, firstRun.deva)).fontSize(size);
  if (runs.length === 1) {
    doc.text(firstRun.text, x, y, { width: boxWidth, align });
    return Math.max(doc.currentLineHeight(true), doc.y - y);
  }

  for (let i = 0; i < runs.length; i += 1) {
    const r = runs[i]!;
    const isFirst = i === 0;
    const isLast = i === runs.length - 1;
    doc.font(fontFor(bold, r.deva)).fontSize(size);
    if (isFirst) {
      doc.text(r.text, x, y, { width: boxWidth, align: 'left', continued: !isLast });
    } else {
      doc.text(r.text, { continued: !isLast });
    }
  }
  return Math.max(doc.currentLineHeight(true), doc.y - y);
}

function drawDocumentHeader(
  doc: PDFKit.PDFDocument,
  params: {
    farmName: string;
    farmLocation: string;
    title: string;
    subtitle: string;
  }
): number {
  let y = MARGIN_PT;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 48).fill('#1F5B3A');
  drawMixedText(doc, params.farmName || 'KrishiOS Farm', MARGIN_PT + 12, y + 9, {
    size: 13,
    bold: true,
    color: '#FFFFFF',
    width: CONTENT_WIDTH - 24
  });
  if (params.farmLocation) {
    drawMixedText(doc, params.farmLocation, MARGIN_PT + 12, y + 27, {
      size: 8.5,
      color: '#DCEBE1',
      width: CONTENT_WIDTH - 24
    });
  }
  y += 58;

  const titleHeight = drawMixedText(doc, params.title, MARGIN_PT, y, {
    size: 14,
    bold: true,
    color: '#10201A',
    width: CONTENT_WIDTH
  });
  y += titleHeight + 3;

  if (params.subtitle) {
    const subHeight = drawMixedText(doc, params.subtitle, MARGIN_PT, y, {
      size: 9,
      color: '#55655C',
      width: CONTENT_WIDTH
    });
    y += subHeight + 8;
  }

  doc
    .moveTo(MARGIN_PT, y)
    .lineTo(MARGIN_PT + CONTENT_WIDTH, y)
    .strokeColor('#E8E0D2')
    .lineWidth(1)
    .stroke();
  return y + 10;
}

interface TableColumnSpec {
  header: string;
  width: number;
  align?: 'left' | 'right' | 'center';
}

function drawTable(
  doc: PDFKit.PDFDocument,
  startY: number,
  columns: TableColumnSpec[],
  rows: string[][],
  totalsRow?: string[]
): number {
  let y = startY;
  const headerHeight = 22;

  const drawHeader = (headerY: number) => {
    doc.rect(MARGIN_PT, headerY, CONTENT_WIDTH, headerHeight).fill('#F4EFE6');
    let cx = MARGIN_PT + 6;
    for (const col of columns) {
      drawMixedText(doc, col.header, cx, headerY + 6, {
        size: 8.5,
        bold: true,
        color: '#10201A',
        width: col.width - 10,
        align: col.align ?? 'left'
      });
      cx += col.width;
    }
    doc
      .moveTo(MARGIN_PT, headerY + headerHeight)
      .lineTo(MARGIN_PT + CONTENT_WIDTH, headerY + headerHeight)
      .strokeColor('#D7CCB8')
      .lineWidth(0.75)
      .stroke();
    return headerY + headerHeight;
  };

  y = drawHeader(y);

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx]!;
    const rowHeight = 20;
    if (y + rowHeight > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = drawHeader(MARGIN_PT);
    }

    if (rowIdx % 2 === 1) {
      doc.rect(MARGIN_PT, y, CONTENT_WIDTH, rowHeight).fill('#FAF8F3');
    }

    let cx = MARGIN_PT + 6;
    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i]!;
      drawMixedText(doc, row[i] ?? '-', cx, y + 5, {
        size: 8.5,
        color: '#10201A',
        width: col.width - 10,
        align: col.align ?? 'left'
      });
      cx += col.width;
    }

    doc
      .moveTo(MARGIN_PT, y + rowHeight)
      .lineTo(MARGIN_PT + CONTENT_WIDTH, y + rowHeight)
      .strokeColor('#E8E0D2')
      .lineWidth(0.5)
      .stroke();
    y += rowHeight;
  }

  if (totalsRow) {
    const rowHeight = 22;
    if (y + rowHeight > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    doc.rect(MARGIN_PT, y, CONTENT_WIDTH, rowHeight).fill('#F4EFE6');
    let cx = MARGIN_PT + 6;
    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i]!;
      drawMixedText(doc, totalsRow[i] ?? '', cx, y + 6, {
        size: 8.8,
        bold: true,
        color: '#10201A',
        width: col.width - 10,
        align: col.align ?? 'left'
      });
      cx += col.width;
    }
    y += rowHeight;
  }

  return y + 10;
}

function drawKeyValueRow(
  doc: PDFKit.PDFDocument,
  y: number,
  items: Array<{ label: string; value: string; bold?: boolean }>
): number {
  const colW = CONTENT_WIDTH / items.length;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 40).fill('#FAF8F3');
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 40).strokeColor('#E8E0D2').lineWidth(0.75).stroke();

  items.forEach((item, idx) => {
    const x = MARGIN_PT + idx * colW + 8;
    drawMixedText(doc, item.label, x, y + 6, {
      size: 7.8,
      color: '#55655C',
      width: colW - 14
    });
    drawMixedText(doc, item.value, x, y + 20, {
      size: 10,
      bold: true,
      color: '#10201A',
      width: colW - 14
    });
  });

  return y + 48;
}

function finalizeFootersAndToBuffer(
  doc: PDFKit.PDFDocument,
  labels: ReportLabels
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const range = doc.bufferedPageRange();
    const generatedDate = formatPdfDate(new Date());
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      const footerY = A4_HEIGHT - 30;
      doc
        .moveTo(MARGIN_PT, footerY - 6)
        .lineTo(MARGIN_PT + CONTENT_WIDTH, footerY - 6)
        .strokeColor('#E8E0D2')
        .lineWidth(0.5)
        .stroke();

      drawMixedText(doc, `${labels.generatedOn}: ${generatedDate}`, MARGIN_PT, footerY, {
        size: 8,
        color: '#55655C',
        width: CONTENT_WIDTH / 2,
        align: 'left'
      });

      const pageLabel = labels.pageOf
        .replace('{{page}}', String(i + 1))
        .replace('{{total}}', String(range.count));
      drawMixedText(doc, pageLabel, MARGIN_PT + CONTENT_WIDTH / 2, footerY, {
        size: 8,
        color: '#55655C',
        width: CONTENT_WIDTH / 2,
        align: 'right'
      });
    }

    doc.end();
  });
}

export async function generateCyclePnlPdfBuffer(
  report: CyclePnlReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const cropDisplay =
    lang === 'mr' && report.cycle.crop_local_name
      ? report.cycle.crop_local_name
      : report.cycle.crop_name;
  const subParts = [
    `${labels.cropLabel}: ${cropDisplay}`,
    report.cycle.plot_name ?? '',
    report.cycle.season_label ? `${labels.seasonLabel}: ${report.cycle.season_label}` : '',
    `${labels.statusLabel}: ${report.cycle.status}`
  ].filter(Boolean);

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? 'KrishiOS',
    farmLocation: farmLoc,
    title: labels.cyclePnlTitle,
    subtitle: subParts.join('  •  ')
  });

  y = drawKeyValueRow(doc, y, [
    { label: labels.netRevenueLabel, value: formatPdfMoney(report.net_revenue_paise, lang) },
    { label: labels.totalCostLabel, value: formatPdfMoney(report.total_cost_paise, lang) },
    { label: labels.grossProfitLabel, value: formatPdfMoney(report.gross_profit_paise, lang) },
    { label: labels.costPerKgLabel, value: formatPdfMoney(report.cost_per_kg_paise, lang) }
  ]);

  if (!report.has_expenses) {
    doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 54).fill('#FAF8F3');
    drawMixedText(doc, labels.noExpensesTitle, MARGIN_PT + 10, y + 10, {
      size: 10.5,
      bold: true,
      width: CONTENT_WIDTH - 20
    });
    drawMixedText(doc, labels.noExpensesHint, MARGIN_PT + 10, y + 27, {
      size: 9,
      color: '#55655C',
      width: CONTENT_WIDTH - 20
    });
    return finalizeFootersAndToBuffer(doc, labels);
  }

  drawMixedText(doc, labels.categoryBreakdownTitle, MARGIN_PT, y, {
    size: 10.5,
    bold: true
  });
  y += 16;

  y = drawTable(
    doc,
    y,
    [
      { header: labels.colCategory, width: CONTENT_WIDTH * 0.42 },
      { header: labels.colGroup, width: CONTENT_WIDTH * 0.2 },
      { header: labels.colSharePct, width: CONTENT_WIDTH * 0.16, align: 'right' },
      { header: labels.colAmount, width: CONTENT_WIDTH * 0.22, align: 'right' }
    ],
    report.expenses_by_category.map((c) => [
      lang === 'mr' && c.local_name ? c.local_name : c.category_name,
      c.group,
      `${c.share_pct.toFixed(1)}%`,
      formatPdfMoney(c.total_paise, lang)
    ]),
    [
      labels.totalLabel,
      '',
      '100.0%',
      formatPdfMoney(report.total_cost_paise, lang)
    ]
  );

  if (report.partner_split) {
    if (y + 80 > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    drawMixedText(doc, labels.partnerSplitTitle, MARGIN_PT, y, {
      size: 10.5,
      bold: true
    });
    y += 16;

    const ps = report.partner_split;
    drawTable(
      doc,
      y,
      [
        { header: labels.partnerLabel, width: CONTENT_WIDTH * 0.28 },
        { header: labels.revenueShareLabel, width: CONTENT_WIDTH * 0.24, align: 'right' },
        { header: labels.expenseShareLabel, width: CONTENT_WIDTH * 0.24, align: 'right' },
        { header: labels.netResultLabel, width: CONTENT_WIDTH * 0.24, align: 'right' }
      ],
      [
        [
          `${labels.farmerShareLabel} (${ps.farmer_revenue_share_pct}%)`,
          formatPdfMoney(ps.farmer_revenue_paise, lang),
          formatPdfMoney(ps.farmer_expense_paise, lang),
          formatPdfMoney(ps.farmer_net_paise, lang)
        ],
        [
          `${ps.partner_name} (${ps.revenue_share_pct}%)`,
          formatPdfMoney(ps.partner_revenue_paise, lang),
          formatPdfMoney(ps.partner_expense_paise, lang),
          formatPdfMoney(ps.partner_net_paise, lang)
        ]
      ]
    );
  }

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generatePartnerStatementPdfBuffer(
  report: PartnerStatementReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    report.period.from || report.period.to
      ? `${report.period.from ?? '...'} - ${report.period.to ?? '...'}`
      : labels.allDatesLabel;

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? 'KrishiOS',
    farmLocation: farmLoc,
    title: labels.partnerStatementTitle,
    subtitle: `${labels.partnerLabel}: ${report.partnership.partner_name}  •  ${labels.cropLabel}: ${report.cycle?.crop_name ?? '-'}  •  ${labels.periodLabel}: ${periodStr}`
  });

  y = drawKeyValueRow(doc, y, [
    { label: labels.totalCreditLabel, value: formatPdfMoney(report.total_credit_paise, lang) },
    { label: labels.totalDebitLabel, value: formatPdfMoney(report.total_debit_paise, lang) },
    { label: labels.closingBalanceLabel, value: formatPdfMoney(report.balance_paise, lang) }
  ]);

  y = drawTable(
    doc,
    y,
    [
      { header: labels.colDate, width: CONTENT_WIDTH * 0.16 },
      { header: labels.colNarration, width: CONTENT_WIDTH * 0.36 },
      { header: labels.colCredit, width: CONTENT_WIDTH * 0.16, align: 'right' },
      { header: labels.colDebit, width: CONTENT_WIDTH * 0.16, align: 'right' },
      { header: labels.colBalance, width: CONTENT_WIDTH * 0.16, align: 'right' }
    ],
    report.lines.map((line) => [
      formatPdfDate(line.entry_date),
      line.narration,
      line.credit_paise > 0 ? formatPdfMoney(line.credit_paise, lang) : '-',
      line.debit_paise > 0 ? formatPdfMoney(line.debit_paise, lang) : '-',
      formatPdfMoney(line.running_balance_paise, lang)
    ]),
    [
      labels.totalLabel,
      '',
      formatPdfMoney(report.total_credit_paise, lang),
      formatPdfMoney(report.total_debit_paise, lang),
      formatPdfMoney(report.balance_paise, lang)
    ]
  );

  if (y + 70 > PAGE_BOTTOM_LIMIT) {
    doc.addPage();
    y = MARGIN_PT;
  }

  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 42).fill('#F4EFE6');
  const closingText = lang === 'mr' ? report.summary_sentence_mr : report.summary_sentence;
  drawMixedText(doc, labels.closingStatementLabel, MARGIN_PT + 10, y + 7, {
    size: 8.5,
    color: '#55655C',
    width: CONTENT_WIDTH - 20
  });
  drawMixedText(doc, closingText, MARGIN_PT + 10, y + 21, {
    size: 11,
    bold: true,
    color: '#10201A',
    width: CONTENT_WIDTH - 20
  });
  y += 64;

  drawMixedText(doc, labels.farmerSignature, MARGIN_PT, y, {
    size: 9,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20
  });
  drawMixedText(doc, labels.partnerSignature, MARGIN_PT + CONTENT_WIDTH / 2 + 20, y, {
    size: 9,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20,
    align: 'right'
  });

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateWorkerStatementPdfBuffer(
  report: WorkerStatementReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    report.period.from || report.period.to
      ? `${report.period.from ?? '...'} - ${report.period.to ?? '...'}`
      : labels.allDatesLabel;

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? 'KrishiOS',
    farmLocation: farmLoc,
    title: labels.workerStatementTitle,
    subtitle: `${labels.workerLabel}: ${report.worker.name} (${report.worker.phone})  •  ${labels.periodLabel}: ${periodStr}`
  });

  y = drawKeyValueRow(doc, y, [
    { label: labels.daysWorkedLabel, value: String(report.total_days) },
    { label: labels.earnedLabel, value: formatPdfMoney(report.earned_paise, lang) },
    { label: labels.paidLabel, value: formatPdfMoney(report.paid_paise, lang) },
    { label: labels.closingBalanceLabel, value: formatPdfMoney(report.balance_paise, lang) }
  ]);

  drawMixedText(doc, labels.attendanceSectionTitle, MARGIN_PT, y, {
    size: 10.5,
    bold: true
  });
  y += 16;

  y = drawTable(
    doc,
    y,
    [
      { header: labels.colDate, width: CONTENT_WIDTH * 0.16 },
      { header: labels.colCrop, width: CONTENT_WIDTH * 0.26 },
      { header: labels.colEmployer, width: CONTENT_WIDTH * 0.2 },
      { header: labels.colUnits, width: CONTENT_WIDTH * 0.18, align: 'right' },
      { header: labels.colAmount, width: CONTENT_WIDTH * 0.2, align: 'right' }
    ],
    report.attendance_rows.map((a) => {
      const unitStr =
        a.wage_type === 'hourly'
          ? `${a.hours_worked}h`
          : a.wage_type === 'piece'
            ? `${a.pieces} pc`
            : `${a.day_fraction}d`;
      return [
        formatPdfDate(a.work_date),
        a.crop_name ?? '-',
        a.employer_name,
        unitStr,
        formatPdfMoney(a.amount_paise, lang)
      ];
    }),
    [labels.totalLabel, '', '', String(report.total_days), formatPdfMoney(report.earned_paise, lang)]
  );

  if (report.payment_rows.length > 0) {
    if (y + 60 > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    drawMixedText(doc, labels.paymentsSectionTitle, MARGIN_PT, y, {
      size: 10.5,
      bold: true
    });
    y += 16;

    drawTable(
      doc,
      y,
      [
        { header: labels.colDate, width: CONTENT_WIDTH * 0.2 },
        { header: labels.colType, width: CONTENT_WIDTH * 0.22 },
        { header: labels.colMode, width: CONTENT_WIDTH * 0.18 },
        { header: labels.colNarration, width: CONTENT_WIDTH * 0.22 },
        { header: labels.colAmount, width: CONTENT_WIDTH * 0.18, align: 'right' }
      ],
      report.payment_rows.map((p) => [
        formatPdfDate(p.payment_date),
        p.type,
        p.mode,
        p.notes || p.payment_ref || '-',
        formatPdfMoney(p.amount_paise, lang)
      ]),
      [labels.totalLabel, '', '', '', formatPdfMoney(report.paid_paise, lang)]
    );
  }

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateReceivablesPdfBuffer(
  report: ReceivablesReportResult,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? 'KrishiOS',
    farmLocation: farmLoc,
    title: labels.receivablesTitle,
    subtitle: `${labels.totalOutstandingLabel}: ${formatPdfMoney(report.summary.total_outstanding_paise, lang)}`
  });

  if (report.buyers.length === 0) {
    drawMixedText(doc, labels.noReceivablesMessage, MARGIN_PT, y + 8, {
      size: 10,
      color: '#55655C'
    });
    return finalizeFootersAndToBuffer(doc, labels);
  }

  drawTable(
    doc,
    y,
    [
      { header: labels.colBuyer, width: CONTENT_WIDTH * 0.28 },
      { header: labels.col0_15, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.col16_30, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.col31_60, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.col60Plus, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.colAmount, width: CONTENT_WIDTH * 0.16, align: 'right' }
    ],
    report.buyers.map((b) => [
      b.buyer_name,
      formatPdfMoney(b.bucket_0_15_paise, lang),
      formatPdfMoney(b.bucket_16_30_paise, lang),
      formatPdfMoney(b.bucket_31_60_paise, lang),
      formatPdfMoney(b.bucket_60_plus_paise, lang),
      formatPdfMoney(b.outstanding_paise, lang)
    ]),
    [
      labels.totalLabel,
      formatPdfMoney(report.summary.bucket_0_15_paise, lang),
      formatPdfMoney(report.summary.bucket_16_30_paise, lang),
      formatPdfMoney(report.summary.bucket_31_60_paise, lang),
      formatPdfMoney(report.summary.bucket_60_plus_paise, lang),
      formatPdfMoney(report.summary.total_outstanding_paise, lang)
    ]
  );

  return finalizeFootersAndToBuffer(doc, labels);
}
