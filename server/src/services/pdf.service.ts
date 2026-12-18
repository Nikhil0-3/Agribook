import PDFDocument from 'pdfkit';
import { APP_NAME } from '../config/brand.js';
import { resolveReportLabels, type ReportLang, type ReportLabels } from '../config/reportLabels.js';
import { resolveBrandLogoPath, resolveServerAssetPath } from '../utils/brandAssets.js';
import { AppError } from '../utils/errors.js';
import {
  formatLocaleDate,
  formatLocaleMoney,
  toLocaleDigits
} from '../utils/localeFormat.js';
import { pickLocalizedName } from '../utils/localizedNames.js';
import { amountToIndianWords } from '../utils/moneyToWords.js';
import { buildStatementVerifyUrl, generateQrPngBuffer } from '../utils/qr.js';
import type { CreditProfileReadyResult } from './creditProfile.service.js';
import type {
  BankIncomeReport,
  BulkAllCyclesReport,
  CycleBankIncomeReport,
  CyclePnlReport,
  InsuranceClaimReport,
  OrchardPdfReport,
  PartnerStatementReport,
  ReceivablesReportResult,
  SeasonComparisonReport,
  SettlementReceiptReport,
  WorkerStatementReport
} from './report.service.js';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
// 12mm margin = 12 * 72 / 25.4 ≈ 34.02 pt
const MARGIN_PT = 34;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_PT * 2;
const PAGE_BOTTOM_LIMIT = A4_HEIGHT - 54;
// 28mm wide brand mark = 28 * 72 / 25.4 ≈ 79.37 pt
const HEADER_LOGO_WIDTH_PT = (28 * 72) / 25.4;

function resolveFontPath(filename: string): string {
  return resolveServerAssetPath('fonts', filename);
}

export function formatPdfMoney(
  paise: number | null | undefined,
  lang: ReportLang,
  englishNumerals = false
): string {
  return formatLocaleMoney(paise, lang, englishNumerals);
}

export function formatPdfDate(
  value: Date | string | null | undefined,
  lang: ReportLang = 'en',
  englishNumerals = false
): string {
  return formatLocaleDate(value, lang, englishNumerals);
}

export function formatPdfDateTime(
  value: Date | string | null | undefined,
  lang: ReportLang = 'en',
  englishNumerals = false
): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const formatted = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  }).format(d);
  return lang === 'mr' || lang === 'hi'
    ? toLocaleDigits(formatted, lang, englishNumerals)
    : formatted;
}

export function formatPdfDigits(
  value: string | number,
  lang: ReportLang,
  englishNumerals = false
): string {
  return toLocaleDigits(value, lang, englishNumerals);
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

const docChunkStore = new WeakMap<PDFKit.PDFDocument, Buffer[]>();

function createDocContext() {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN_PT, bottom: MARGIN_PT, left: MARGIN_PT, right: MARGIN_PT },
    bufferPages: true,
    info: {
      Producer: `${APP_NAME} 2.0`,
      Creator: `${APP_NAME} 2.0`
    }
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  docChunkStore.set(doc, chunks);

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
    lineBreak?: boolean;
  } = {}
): number {
  const size = options.size ?? 9;
  const bold = options.bold ?? false;
  const color = options.color ?? '#10201A';
  const align = options.align ?? 'left';
  const boxWidth = options.width ?? CONTENT_WIDTH;
  const lineBreak = options.lineBreak ?? true;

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
    doc.text(firstRun.text, x, y, { width: boxWidth, align, lineBreak });
    return lineBreak ? Math.max(doc.currentLineHeight(true), doc.y - y) : doc.currentLineHeight(true);
  }

  for (let i = 0; i < runs.length; i += 1) {
    const r = runs[i]!;
    const isFirst = i === 0;
    const isLast = i === runs.length - 1;
    doc.font(fontFor(bold, r.deva)).fontSize(size);
    if (isFirst) {
      doc.text(r.text, x, y, { width: boxWidth, align: 'left', lineBreak, continued: !isLast });
    } else {
      doc.text(r.text, { lineBreak, continued: !isLast });
    }
  }
  return lineBreak ? Math.max(doc.currentLineHeight(true), doc.y - y) : doc.currentLineHeight(true);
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
  const headerPaddingY = 8;
  const logoSize = HEADER_LOGO_WIDTH_PT;
  const headerHeight = Math.ceil(logoSize + headerPaddingY * 2);

  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, headerHeight).fill('#1F5B3A');

  const logoX = MARGIN_PT + 10;
  const logoY = y + headerPaddingY;
  doc.roundedRect(logoX, logoY, logoSize, logoSize, 6).fill('#FAF8F3');
  doc.image(resolveBrandLogoPath(), logoX + 5, logoY + 5, {
    width: logoSize - 10,
    height: logoSize - 10,
    fit: [logoSize - 10, logoSize - 10],
    align: 'center',
    valign: 'center'
  });

  const textX = logoX + logoSize + 14;
  const textWidth = CONTENT_WIDTH - (textX - MARGIN_PT) - 12;
  const blockTopY = y + (params.farmLocation ? 23 : 31);

  const brandEyebrowHeight = drawMixedText(doc, APP_NAME.toUpperCase(), textX, blockTopY, {
    size: 8,
    bold: true,
    color: '#BCE0CB',
    width: textWidth
  });
  const farmNameHeight = drawMixedText(
    doc,
    params.farmName || `${APP_NAME} Farm`,
    textX,
    blockTopY + brandEyebrowHeight + 2,
    {
      size: 14,
      bold: true,
      color: '#FFFFFF',
      width: textWidth
    }
  );
  if (params.farmLocation) {
    drawMixedText(doc, params.farmLocation, textX, blockTopY + brandEyebrowHeight + farmNameHeight + 4, {
      size: 8.5,
      color: '#DCEBE1',
      width: textWidth
    });
  }
  y += headerHeight + 10;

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
  labels: ReportLabels,
  integrityFooterLine?: string,
  monochrome = false
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const existingChunks = docChunkStore.get(doc);
    const chunks: Buffer[] = existingChunks ?? [];
    if (!existingChunks) {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    }
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const range = doc.bufferedPageRange();
    const generatedDate = formatPdfDate(new Date());
    const ruleColor = monochrome ? '#CCCCCC' : '#E8E0D2';
    const integrityColor = monochrome ? '#000000' : '#1F5B3A';
    const metaColor = monochrome ? '#333333' : '#55655C';
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      const prevBottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const footerY = A4_HEIGHT - 38;
      const lineY = integrityFooterLine ? footerY - 15 : footerY - 6;
      doc
        .moveTo(MARGIN_PT, lineY)
        .lineTo(MARGIN_PT + CONTENT_WIDTH, lineY)
        .strokeColor(ruleColor)
        .lineWidth(0.5)
        .stroke();

      if (integrityFooterLine) {
        drawMixedText(doc, integrityFooterLine, MARGIN_PT, footerY - 12, {
          size: 7.2,
          color: integrityColor,
          width: CONTENT_WIDTH,
          align: 'left',
          lineBreak: false
        });
      }

      drawMixedText(doc, `${labels.generatedOn}: ${generatedDate}`, MARGIN_PT, footerY, {
        size: 8,
        color: metaColor,
        width: CONTENT_WIDTH / 2,
        align: 'left',
        lineBreak: false
      });

      const pageLabel = labels.pageOf
        .replace('{{page}}', String(i + 1))
        .replace('{{total}}', String(range.count));
      drawMixedText(doc, pageLabel, MARGIN_PT + CONTENT_WIDTH / 2, footerY, {
        size: 8,
        color: metaColor,
        width: CONTENT_WIDTH / 2,
        align: 'right',
        lineBreak: false
      });
      doc.page.margins.bottom = prevBottomMargin;
    }

    doc.end();
  });
}

function compactCategoriesForSinglePage(
  rows: ReadonlyArray<{
    category_id: string;
    category_name: string;
    names: { en?: string; mr?: string; hi?: string } | null;
    group: string;
    total_paise: number;
    share_pct: number;
  }>,
  lang: ReportLang,
  maxRows = 7
): Array<{ label: string; group: string; sharePct: number; totalPaise: number }> {
  if (rows.length <= maxRows) {
    return rows.map((r) => ({
      label: pickLocalizedName(r.names, lang, r.category_name),
      group: r.group,
      sharePct: r.share_pct,
      totalPaise: r.total_paise
    }));
  }
  const head = rows.slice(0, maxRows - 1);
  const rest = rows.slice(maxRows - 1);
  const otherTotal = rest.reduce((sum, r) => sum + r.total_paise, 0);
  const otherPct = rest.reduce((sum, r) => sum + r.share_pct, 0);
  const otherName =
    lang === 'mr' ? 'इतर खर्च प्रकार' : lang === 'hi' ? 'अन्य खर्च श्रेणियाँ' : 'Other categories';
  return [
    ...head.map((r) => ({
      label: pickLocalizedName(r.names, lang, r.category_name),
      group: r.group,
      sharePct: r.share_pct,
      totalPaise: r.total_paise
    })),
    {
      label: otherName,
      group: '-',
      sharePct: Math.round(otherPct * 10) / 10,
      totalPaise: otherTotal
    }
  ];
}

function drawBwSectionTable(
  doc: PDFKit.PDFDocument,
  startY: number,
  columns: TableColumnSpec[],
  rows: Array<Array<string>>,
  totalsRow: Array<string>
): number {
  let y = startY;
  const headerH = 18;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, headerH).fill('#EAEAEA');
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, headerH).strokeColor('#000000').lineWidth(0.7).stroke();
  let hx = MARGIN_PT + 5;
  for (const col of columns) {
    drawMixedText(doc, col.header, hx, y + 4, {
      size: 7.8,
      bold: true,
      color: '#000000',
      width: col.width - 8,
      align: col.align ?? 'left',
      lineBreak: false
    });
    hx += col.width;
  }
  y += headerH;

  const rowH = 15;
  for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
    const row = rows[rIdx]!;
    if (rIdx % 2 === 1) {
      doc.rect(MARGIN_PT, y, CONTENT_WIDTH, rowH).fill('#F8F8F8');
    }
    let cx = MARGIN_PT + 5;
    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i]!;
      drawMixedText(doc, row[i] ?? '-', cx, y + 3.5, {
        size: 7.8,
        color: '#000000',
        width: col.width - 8,
        align: col.align ?? 'left',
        lineBreak: false
      });
      cx += col.width;
    }
    doc
      .moveTo(MARGIN_PT, y + rowH)
      .lineTo(MARGIN_PT + CONTENT_WIDTH, y + rowH)
      .strokeColor('#CCCCCC')
      .lineWidth(0.4)
      .stroke();
    y += rowH;
  }

  const totH = 18;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, totH).fill('#EAEAEA');
  doc
    .moveTo(MARGIN_PT, y)
    .lineTo(MARGIN_PT + CONTENT_WIDTH, y)
    .strokeColor('#000000')
    .lineWidth(0.8)
    .stroke();
  let tx = MARGIN_PT + 5;
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i]!;
    drawMixedText(doc, totalsRow[i] ?? '', tx, y + 4, {
      size: 8.2,
      bold: true,
      color: '#000000',
      width: col.width - 8,
      align: col.align ?? 'left',
      lineBreak: false
    });
    tx += col.width;
  }
  y += totH;
  return y + 7;
}

function isVerifiableLedgerHash(hash?: string | null): hash is string {
  return typeof hash === 'string' && /^[a-f0-9]{16,128}$/i.test(hash.trim());
}

function assertEnglishPdfOnly(lang: ReportLang): void {
  if (lang === 'mr' || lang === 'hi') {
    throw new AppError(
      409,
      'PDF_NOT_AVAILABLE_IN_LANGUAGE',
      'Server-side PDF generation is available in English only. Use the print-ready HTML view to print or save as PDF in Marathi or Hindi.',
      { language: lang }
    );
  }
}

async function appendCyclePnlToDoc(
  doc: PDFKit.PDFDocument,
  report: CyclePnlReport,
  labels: ReportLabels,
  lang: ReportLang,
  addLeadingPageBreak: boolean
): Promise<void> {
  if (addLeadingPageBreak) {
    doc.addPage();
  }

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const cropDisplay = pickLocalizedName(report.cycle.crop_names, lang, report.cycle.crop_name);
  const subParts = [
    `${labels.cropLabel}: ${cropDisplay}`,
    report.cycle.plot_name ?? '',
    report.cycle.season_label ? `${labels.seasonLabel}: ${report.cycle.season_label}` : '',
    `${labels.statusLabel}: ${report.cycle.status}`
  ].filter(Boolean);

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? APP_NAME,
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
    return;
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
      pickLocalizedName(c.names, lang, c.category_name),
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

  const rows = report.expense_rows ?? [];
  if (rows.length > 0) {
    if (y + 80 > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    drawMixedText(doc, labels.expenseListingTitle, MARGIN_PT, y, {
      size: 10.5,
      bold: true
    });
    y += 16;

    y = drawTable(
      doc,
      y,
      [
        { header: labels.colDate, width: CONTENT_WIDTH * 0.16 },
        { header: labels.colCategory, width: CONTENT_WIDTH * 0.24 },
        { header: labels.colNotes, width: CONTENT_WIDTH * 0.38 },
        { header: labels.colAmount, width: CONTENT_WIDTH * 0.22, align: 'right' }
      ],
      rows.map((exp) => {
        const noteParts = [exp.description, exp.has_bill_photo ? labels.billPhotoAttachedNote : ''].filter(Boolean);
        return [
          formatPdfDate(exp.expense_date),
          pickLocalizedName(exp.names, lang, exp.category_name),
          noteParts.join(' • ') || '-',
          formatPdfMoney(exp.amount_paise, lang)
        ];
      })
    );
  }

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
    y = drawTable(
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

  if (isVerifiableLedgerHash(report.ledger_head_hash)) {
    const verifyUrl = buildStatementVerifyUrl(report.ledger_head_hash);
    const qrPng = await generateQrPngBuffer(verifyUrl);
    if (y + 84 > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 72).fillAndStroke('#FAF8F3', '#E8E0D2');
    const qrX = MARGIN_PT + 8;
    doc.image(qrPng, qrX, y + 6, { width: 60, height: 60 });
    drawMixedText(doc, labels.scanQrToVerifyLabel, qrX + 70, y + 12, {
      size: 8.5,
      bold: true,
      color: '#10201A',
      width: CONTENT_WIDTH - 86
    });
    drawMixedText(
      doc,
      `${labels.hashChainLabel}: /verify/${report.ledger_head_hash.slice(0, 18)}...`,
      qrX + 70,
      y + 28,
      {
        size: 7.5,
        color: '#55655C',
        width: CONTENT_WIDTH - 86
      }
    );
    drawMixedText(doc, verifyUrl, qrX + 70, y + 43, {
      size: 7.2,
      color: '#1F5B3A',
      width: CONTENT_WIDTH - 86
    });
  }
}

export async function generateCyclePnlPdfBuffer(
  report: CyclePnlReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();
  await appendCyclePnlToDoc(doc, report, labels, lang, false);
  const integrityFooterLine = isVerifiableLedgerHash(report.ledger_head_hash)
    ? `Integrity: ${report.ledger_verified_count ?? 0} entries verified | Head: ${report.ledger_head_hash} | Verify: ${buildStatementVerifyUrl(report.ledger_head_hash)}`
    : undefined;
  return finalizeFootersAndToBuffer(doc, labels, integrityFooterLine);
}

export async function generatePartnerStatementPdfBuffer(
  report: PartnerStatementReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    report.period.from || report.period.to
      ? `${report.period.from ?? '...'} - ${report.period.to ?? '...'}`
      : labels.allDatesLabel;

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? APP_NAME,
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
      line.has_bill_photo ? `${line.narration} (${labels.billPhotoAttachedNote})` : line.narration,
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

  if (y + 165 > PAGE_BOTTOM_LIMIT) {
    doc.addPage();
    y = MARGIN_PT;
  }

  const isNegative = report.balance_paise < 0;
  const hasPendingSettlement = report.partnership.settlement_status === 'pending';
  const hasAttestedSettlement = report.partnership.settlement_status === 'attested';
  const boxHeight = hasPendingSettlement && report.partnership.pending_settlement ? 74 : 62;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH - 80, boxHeight).fill(isNegative ? '#FDF1EE' : '#F4EFE6');
  const closingText = lang === 'mr' ? report.summary_sentence_mr : report.summary_sentence;
  const ownerAtLabel = formatPdfDateTime(report.partnership.owner_attested_at, lang);
  const partnerAtLabel = formatPdfDateTime(report.partnership.partner_attested_at, lang);
  const methodSummaryParts = [
    !hasPendingSettlement && report.partnership.owner_attested_method
      ? `${labels.farmerShareLabel}: ${report.partnership.owner_attested_method}${ownerAtLabel ? ` (${ownerAtLabel})` : ''}`
      : '',
    !hasPendingSettlement && report.partnership.partner_attested_method
      ? `${labels.partnerShareLabel}: ${report.partnership.partner_attested_method}${partnerAtLabel ? ` (${partnerAtLabel})` : ''}`
      : ''
  ].filter(Boolean);
  const methodSuffix = methodSummaryParts.length > 0 ? ` (${methodSummaryParts.join(' | ')})` : '';
  const attestationLine = hasAttestedSettlement
    ? `${labels.attestedBothPartiesLabel}${methodSuffix}`
    : report.partnership.settlement_status === 'disputed'
      ? `${labels.disputedSettlementLabel}: ${report.partnership.settlement_dispute_reason}${methodSuffix}`
      : hasPendingSettlement
        ? labels.proposedAwaitingConfirmationLabel
        : `${labels.awaitingPartnerConfirmationLabel}${methodSuffix}`;

  drawMixedText(doc, labels.closingStatementLabel, MARGIN_PT + 10, y + 7, {
    size: 8.5,
    color: isNegative ? '#A8492B' : '#55655C',
    width: CONTENT_WIDTH - 100
  });
  drawMixedText(doc, closingText, MARGIN_PT + 10, y + 20, {
    size: 11,
    bold: true,
    color: isNegative ? '#A8492B' : '#10201A',
    width: CONTENT_WIDTH - 100
  });
  drawMixedText(doc, attestationLine, MARGIN_PT + 10, y + 38, {
    size: 7.8,
    bold: true,
    color: hasAttestedSettlement ? '#1F5B3A' : '#A8492B',
    width: CONTENT_WIDTH - 100
  });
  if (hasPendingSettlement && report.partnership.pending_settlement) {
    const ps = report.partnership.pending_settlement;
    const proposedMsg = `Settlement of ${formatPdfMoney(ps.amount_paise, lang)} proposed on ${formatPdfDate(ps.proposed_at)} - awaiting your confirmation`;
    drawMixedText(doc, proposedMsg, MARGIN_PT + 10, y + 52, {
      size: 7.5,
      color: '#55655C',
      width: CONTENT_WIDTH - 100
    });
  }

  const hasValidHash = isVerifiableLedgerHash(report.integrity.head_hash);
  const verifyUrl = hasValidHash ? buildStatementVerifyUrl(report.integrity.head_hash) : '';
  if (hasValidHash) {
    const qrPng = await generateQrPngBuffer(verifyUrl);
    const qrX = MARGIN_PT + CONTENT_WIDTH - 70;
    doc.image(qrPng, qrX, y, { width: 64, height: 64 });
    drawMixedText(doc, labels.scanQrToVerifyLabel, qrX - 8, y + 66, {
      size: 6.8,
      color: '#55655C',
      width: 80,
      align: 'center'
    });
  }

  y += 96;

  drawMixedText(doc, '______________________________', MARGIN_PT, y, {
    size: 9.5,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20
  });
  drawMixedText(doc, '______________________________', MARGIN_PT + CONTENT_WIDTH / 2 + 20, y, {
    size: 9.5,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20,
    align: 'right'
  });
  y += 14;
  drawMixedText(doc, `${labels.farmerSignature}: ${report.farmer_name}`, MARGIN_PT, y, {
    size: 9,
    bold: true,
    color: '#10201A',
    width: CONTENT_WIDTH / 2 - 20
  });
  drawMixedText(
    doc,
    `${labels.partnerSignature}: ${report.partnership.partner_name}`,
    MARGIN_PT + CONTENT_WIDTH / 2 + 20,
    y,
    {
      size: 9,
      bold: true,
      color: '#10201A',
      width: CONTENT_WIDTH / 2 - 20,
      align: 'right'
    }
  );
  y += 14;
  drawMixedText(doc, labels.signatureDateLabel, MARGIN_PT, y, {
    size: 8.5,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20
  });
  drawMixedText(doc, labels.signatureDateLabel, MARGIN_PT + CONTENT_WIDTH / 2 + 20, y, {
    size: 8.5,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20,
    align: 'right'
  });

  const integrityFooterLine = !hasValidHash
    ? undefined
    : report.integrity.ok
      ? `Integrity: ${report.integrity.verified_count} entries verified, chain intact | Head: ${report.integrity.head_hash} | Verify: ${verifyUrl}`
      : `Integrity alert: chain broken at entry ${(report.integrity.broken_entry?.index ?? 0) + 1} | Head: ${report.integrity.head_hash}`;

  return finalizeFootersAndToBuffer(doc, labels, integrityFooterLine);
}

export async function generateWorkerStatementPdfBuffer(
  report: WorkerStatementReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    report.period.from || report.period.to
      ? `${report.period.from ?? '...'} - ${report.period.to ?? '...'}`
      : labels.allDatesLabel;

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? APP_NAME,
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
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? APP_NAME,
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

function appendOrchardToDoc(
  doc: PDFKit.PDFDocument,
  report: OrchardPdfReport,
  labels: ReportLabels,
  lang: ReportLang,
  addLeadingPageBreak: boolean
): void {
  if (addLeadingPageBreak) {
    doc.addPage();
  }

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const cropDisplay = pickLocalizedName(report.cycle.crop_names, lang, report.cycle.crop_name);

  const subtitleParts = [
    cropDisplay,
    report.cycle.variety ? report.cycle.variety : '',
    report.cycle.plot_name ? report.cycle.plot_name : '',
    report.cycle.planting_date
      ? `${labels.plantingDateLabel}: ${formatPdfDate(report.cycle.planting_date)}`
      : ''
  ].filter(Boolean);

  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? APP_NAME,
    farmLocation: farmLoc,
    title: labels.orchardReportTitle,
    subtitle: subtitleParts.join(' · ')
  });

  const { summary } = report;
  y = drawKeyValueRow(doc, y, [
    { label: labels.totalCostLabel, value: formatPdfMoney(summary.lifetime.total_expenses_paise, lang) },
    { label: labels.netRevenueLabel, value: formatPdfMoney(summary.lifetime.total_revenue_paise, lang) },
    { label: labels.grossProfitLabel, value: formatPdfMoney(summary.lifetime.net_paise, lang), bold: true },
    {
      label: labels.harvestedWeightLabel,
      value: summary.lifetime.harvest_kg > 0 ? `${summary.lifetime.harvest_kg} kg` : '-'
    }
  ]);

  y = drawKeyValueRow(doc, y, [
    { label: labels.establishmentLabel, value: formatPdfMoney(summary.establishment_paise, lang) },
    { label: labels.maintenanceLabel, value: formatPdfMoney(summary.maintenance_paise, lang) },
    {
      label: labels.avgAnnualMaintenanceLabel,
      value: formatPdfMoney(summary.average_annual_maintenance_paise, lang)
    },
    {
      label: labels.costPerKgLabel,
      value:
        summary.lifetime.cost_per_kg_paise !== null
          ? formatPdfMoney(summary.lifetime.cost_per_kg_paise, lang)
          : '-'
    }
  ]);

  const remainingToRecover = Math.max(
    0,
    summary.lifetime.total_expenses_paise - summary.lifetime.total_revenue_paise
  );
  const breakEvenText =
    summary.break_even_year !== null
      ? labels.breakEvenReached.replace('{{year}}', String(summary.break_even_year))
      : labels.breakEvenNotReached.replace(
          '{{amount}}',
          formatPdfMoney(remainingToRecover, lang)
        );

  doc
    .rect(MARGIN_PT, y, CONTENT_WIDTH, 28)
    .fill(summary.break_even_year !== null ? '#E9F5EE' : '#FDF3E7');
  doc
    .rect(MARGIN_PT, y, CONTENT_WIDTH, 28)
    .strokeColor(summary.break_even_year !== null ? '#B7DFC7' : '#EED2A4')
    .lineWidth(0.75)
    .stroke();
  drawMixedText(doc, breakEvenText, MARGIN_PT + 10, y + 8, {
    size: 9.2,
    bold: true,
    color: summary.break_even_year !== null ? '#1F5B3A' : '#8A5300',
    width: CONTENT_WIDTH - 20
  });
  y += 38;

  drawMixedText(doc, labels.yearBreakdownTitle, MARGIN_PT, y, {
    size: 11,
    bold: true,
    color: '#10201A',
    width: CONTENT_WIDTH
  });
  y += 18;

  if (summary.years.length > 0) {
    drawTable(
      doc,
      y,
      [
        { header: labels.cropYearLabel, width: CONTENT_WIDTH * 0.11 },
        { header: labels.establishmentLabel, width: CONTENT_WIDTH * 0.16, align: 'right' },
        { header: labels.maintenanceLabel, width: CONTENT_WIDTH * 0.16, align: 'right' },
        { header: labels.totalCostLabel, width: CONTENT_WIDTH * 0.15, align: 'right' },
        { header: labels.netRevenueLabel, width: CONTENT_WIDTH * 0.15, align: 'right' },
        { header: labels.grossProfitLabel, width: CONTENT_WIDTH * 0.15, align: 'right' },
        { header: labels.harvestedWeightLabel, width: CONTENT_WIDTH * 0.12, align: 'right' }
      ],
      summary.years.map((yr) => [
        String(yr.crop_year),
        formatPdfMoney(yr.establishment_paise, lang),
        formatPdfMoney(yr.maintenance_paise, lang),
        formatPdfMoney(yr.total_expenses_paise, lang),
        formatPdfMoney(yr.total_revenue_paise, lang),
        formatPdfMoney(yr.net_paise, lang),
        yr.harvest_kg > 0 ? `${yr.harvest_kg} kg` : '-'
      ]),
      [
        labels.totalLabel,
        formatPdfMoney(summary.establishment_paise, lang),
        formatPdfMoney(summary.maintenance_paise, lang),
        formatPdfMoney(summary.lifetime.total_expenses_paise, lang),
        formatPdfMoney(summary.lifetime.total_revenue_paise, lang),
        formatPdfMoney(summary.lifetime.net_paise, lang),
        summary.lifetime.harvest_kg > 0 ? `${summary.lifetime.harvest_kg} kg` : '-'
      ]
    );
  }

  const cumulativeMap = new Map(summary.cumulative.map((c) => [c.crop_year, c.cumulative_net_paise]));

  for (const yr of summary.years) {
    doc.addPage();
    const yearDetails = report.year_details[yr.crop_year] ?? { categories: [], sales: [] };
    const dateSpan =
      yr.first_activity && yr.last_activity
        ? `${formatPdfDate(yr.first_activity)} - ${formatPdfDate(yr.last_activity)}`
        : labels.allDatesLabel;

    let yy = drawDocumentHeader(doc, {
      farmName: report.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: `${cropDisplay} - ${labels.cropYearLabel} ${yr.crop_year}`,
      subtitle: `${labels.periodLabel}: ${dateSpan}`
    });

    yy = drawKeyValueRow(doc, yy, [
      { label: labels.totalCostLabel, value: formatPdfMoney(yr.total_expenses_paise, lang) },
      { label: labels.establishmentLabel, value: formatPdfMoney(yr.establishment_paise, lang) },
      { label: labels.maintenanceLabel, value: formatPdfMoney(yr.maintenance_paise, lang) },
      { label: labels.netRevenueLabel, value: formatPdfMoney(yr.total_revenue_paise, lang) }
    ]);

    yy = drawKeyValueRow(doc, yy, [
      { label: labels.grossProfitLabel, value: formatPdfMoney(yr.net_paise, lang), bold: true },
      {
        label: labels.harvestedWeightLabel,
        value: yr.harvest_kg > 0 ? `${yr.harvest_kg} kg` : '-'
      },
      {
        label: labels.costPerKgLabel,
        value: yr.cost_per_kg_paise !== null ? formatPdfMoney(yr.cost_per_kg_paise, lang) : '-'
      },
      {
        label: labels.cumulativeNetLabel,
        value: formatPdfMoney(cumulativeMap.get(yr.crop_year) ?? 0, lang),
        bold: true
      }
    ]);

    drawMixedText(doc, labels.categoryBreakdownTitle, MARGIN_PT, yy, {
      size: 10.5,
      bold: true,
      color: '#10201A',
      width: CONTENT_WIDTH
    });
    yy += 16;

    if (yearDetails.categories.length === 0) {
      drawMixedText(doc, labels.noExpensesTitle, MARGIN_PT, yy, {
        size: 9,
        color: '#55655C',
        width: CONTENT_WIDTH
      });
      yy += 20;
    } else {
      // Cap category rows on each year page to preserve strictly 1 page per crop year
      const maxCats = yearDetails.categories.slice(0, 10);
      yy = drawTable(
        doc,
        yy,
        [
          { header: labels.colCategory, width: CONTENT_WIDTH * 0.48 },
          { header: labels.colType, width: CONTENT_WIDTH * 0.24 },
          { header: labels.colAmount, width: CONTENT_WIDTH * 0.28, align: 'right' }
        ],
        maxCats.map((cat) => [
          pickLocalizedName(cat.names, lang, cat.category_name),
          cat.is_establishment ? labels.establishmentLabel : labels.maintenanceLabel,
          formatPdfMoney(cat.total_paise, lang)
        ]),
        [labels.totalLabel, '', formatPdfMoney(yr.total_expenses_paise, lang)]
      );
    }

    if (yearDetails.sales.length > 0 && yy + 80 <= PAGE_BOTTOM_LIMIT) {
      drawMixedText(doc, labels.harvestSalesTitle, MARGIN_PT, yy, {
        size: 10.5,
        bold: true,
        color: '#10201A',
        width: CONTENT_WIDTH
      });
      yy += 16;
      const maxSales = yearDetails.sales.slice(0, 5);
      drawTable(
        doc,
        yy,
        [
          { header: labels.colDate, width: CONTENT_WIDTH * 0.2 },
          { header: labels.colBuyer, width: CONTENT_WIDTH * 0.36 },
          { header: labels.colUnits, width: CONTENT_WIDTH * 0.2, align: 'right' },
          { header: labels.colAmount, width: CONTENT_WIDTH * 0.24, align: 'right' }
        ],
        maxSales.map((s) => [
          formatPdfDate(s.sale_date),
          s.buyer_name,
          `${s.quantity} ${s.unit}`,
          formatPdfMoney(s.net_paise, lang)
        ]),
        [labels.totalLabel, '', yr.harvest_kg > 0 ? `${yr.harvest_kg} kg` : '', formatPdfMoney(yr.total_revenue_paise, lang)]
      );
    }
  }
}

export async function generateOrchardPdfBuffer(
  report: OrchardPdfReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();
  appendOrchardToDoc(doc, report, labels, lang, false);
  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateAllOrchardsPdfBuffer(
  payload: { farm: OrchardPdfReport['farm']; orchards: OrchardPdfReport[] },
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();
  const farmLoc = [payload.farm?.village, payload.farm?.district].filter(Boolean).join(', ');

  if (payload.orchards.length === 0) {
    const y = drawDocumentHeader(doc, {
      farmName: payload.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.allOrchardsTitle,
      subtitle: ''
    });
    drawMixedText(doc, labels.noOrchardsMessage, MARGIN_PT, y + 8, {
      size: 10,
      color: '#55655C'
    });
    return finalizeFootersAndToBuffer(doc, labels);
  }

  payload.orchards.forEach((orchard, index) => {
    appendOrchardToDoc(doc, orchard, labels, lang, index > 0);
  });

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateSettlementReceiptPdfBuffer(
  receipt: SettlementReceiptReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [receipt.farm?.village, receipt.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    receipt.period_from || receipt.period_to
      ? `${receipt.period_from ? formatPdfDate(receipt.period_from) : '...'} - ${receipt.period_to ? formatPdfDate(receipt.period_to) : '...'}`
      : labels.allDatesLabel;

  let y = drawDocumentHeader(doc, {
    farmName: receipt.farm?.name ?? APP_NAME,
    farmLocation: farmLoc,
    title: labels.settlementReceiptTitle,
    subtitle: `${labels.receiptNoLabel}: #${receipt.receipt_id.slice(-8).toUpperCase()}  •  ${labels.colDate}: ${formatPdfDate(receipt.settled_at)}`
  });

  const isReversedDir = receipt.direction === 'partner_pays_farmer';
  doc
    .rect(MARGIN_PT, y, CONTENT_WIDTH, 68)
    .fillAndStroke(isReversedDir ? '#FDF1EE' : '#EEF5F0', isReversedDir ? '#A8492B' : '#B7DFC7');

  drawMixedText(doc, labels.amountFiguresLabel, MARGIN_PT + 12, y + 10, {
    size: 9,
    color: isReversedDir ? '#A8492B' : '#1F5B3A',
    width: CONTENT_WIDTH - 24
  });
  drawMixedText(doc, formatPdfMoney(receipt.amount_paise, lang), MARGIN_PT + 12, y + 23, {
    size: 18,
    bold: true,
    color: isReversedDir ? '#A8492B' : '#10201A',
    width: CONTENT_WIDTH - 24
  });
  const amountWords = amountToIndianWords(receipt.amount_paise, lang);
  drawMixedText(doc, `${labels.amountWordsLabel}: ${amountWords}`, MARGIN_PT + 12, y + 46, {
    size: 9.5,
    bold: true,
    color: '#10201A',
    width: CONTENT_WIDTH - 24
  });
  y += 84;

  const attestationText =
    receipt.settlement_status === 'attested'
      ? labels.attestedBothPartiesLabel
      : receipt.settlement_status === 'disputed'
        ? labels.disputedSettlementLabel
        : receipt.settlement_status === 'pending'
          ? labels.proposedAwaitingConfirmationLabel
          : labels.awaitingPartnerConfirmationLabel;

  const directionSummary =
    receipt.direction === 'partner_pays_farmer'
      ? `${receipt.partner_name} -> ${receipt.farmer_name}`
      : `${receipt.farmer_name} -> ${receipt.partner_name}`;

  const ownerReceiptAt = formatPdfDateTime(receipt.owner_attested_at, lang);
  const partnerReceiptAt = formatPdfDateTime(receipt.partner_attested_at, lang);
  const methodParts = [
    receipt.owner_attested_method
      ? `${labels.farmerShareLabel}: ${receipt.owner_attested_method}${ownerReceiptAt ? ` (${ownerReceiptAt})` : ''}`
      : '',
    receipt.partner_attested_method
      ? `${labels.partnerShareLabel}: ${receipt.partner_attested_method}${partnerReceiptAt ? ` (${partnerReceiptAt})` : ''}`
      : 'pending'
  ].filter(Boolean);
  const attestationMethodText = methodParts.join(' | ') || 'session';

  y = drawTable(
    doc,
    y,
    [
      { header: labels.colType, width: CONTENT_WIDTH * 0.34 },
      { header: labels.colNarration, width: CONTENT_WIDTH * 0.66 }
    ],
    [
      [labels.farmerShareLabel, receipt.farmer_name],
      [labels.partnerShareLabel, receipt.partner_name],
      [labels.directionLabel, directionSummary],
      [labels.cropLabel, `${receipt.cycle?.crop_name ?? '-'}${receipt.cycle?.season_label ? ` (${receipt.cycle.season_label})` : ''}`],
      [labels.periodLabel, periodStr],
      [labels.modeLabel, receipt.mode],
      [labels.attestationStateLabel, attestationText],
      [labels.attestationMethodLabel, attestationMethodText],
      [labels.noteLabel, receipt.note || '-']
    ]
  );

  y += 28;
  drawMixedText(doc, '______________________________', MARGIN_PT, y, {
    size: 10,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20
  });
  drawMixedText(doc, '______________________________', MARGIN_PT + CONTENT_WIDTH / 2 + 20, y, {
    size: 10,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20,
    align: 'right'
  });
  y += 16;

  drawMixedText(
    doc,
    `${labels.farmerSignature}: ${receipt.farmer_name}`,
    MARGIN_PT,
    y,
    {
      size: 9,
      bold: true,
      color: '#10201A',
      width: CONTENT_WIDTH / 2 - 20
    }
  );
  drawMixedText(
    doc,
    `${labels.partnerSignature}: ${receipt.partner_name}`,
    MARGIN_PT + CONTENT_WIDTH / 2 + 20,
    y,
    {
      size: 9,
      bold: true,
      color: '#10201A',
      width: CONTENT_WIDTH / 2 - 20,
      align: 'right'
    }
  );
  y += 14;
  drawMixedText(doc, labels.signatureDateLabel, MARGIN_PT, y, {
    size: 8.5,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20
  });
  drawMixedText(doc, labels.signatureDateLabel, MARGIN_PT + CONTENT_WIDTH / 2 + 20, y, {
    size: 8.5,
    color: '#55655C',
    width: CONTENT_WIDTH / 2 - 20,
    align: 'right'
  });

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateBankIncomePdfBuffer(
  report: BankIncomeReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm.village, report.farm.district].filter(Boolean).join(', ');
  let y = drawDocumentHeader(doc, {
    farmName: report.farm.name || APP_NAME,
    farmLocation: farmLoc,
    title: labels.bankIncomeTitle,
    subtitle: `${labels.bankIncomeSubtitle}  •  ${labels.financialYearLabel}: ${report.crop_year}`
  });

  y = drawKeyValueRow(doc, y, [
    { label: labels.applicantFarmerLabel, value: report.farm.farmer_name },
    { label: labels.contactPhoneLabel, value: report.farm.farmer_phone || '-' },
    { label: labels.farmVillageLabel, value: farmLoc || '-' }
  ]);

  const attestLabel =
    report.attestation_summary.state === 'attested'
      ? labels.attestedBothPartiesLabel
      : report.attestation_summary.state === 'pending'
        ? labels.awaitingPartnerConfirmationLabel
        : report.attestation_summary.state === 'disputed'
          ? labels.disputedSettlementLabel
          : 'Sole Proprietor (Farmer-only)';

  y = drawKeyValueRow(doc, y, [
    { label: labels.grossRevenueLabel, value: formatPdfMoney(report.totals.gross_revenue_paise, lang) },
    { label: labels.totalCostLabel, value: formatPdfMoney(report.totals.total_cost_paise, lang) },
    { label: labels.netSurplusLabel, value: formatPdfMoney(report.totals.net_surplus_paise, lang) },
    { label: labels.attestationStateLabel, value: attestLabel }
  ]);

  drawMixedText(doc, labels.cropLabel, MARGIN_PT, y, { size: 10.5, bold: true });
  y += 16;

  y = drawTable(
    doc,
    y,
    [
      { header: labels.colCrop, width: CONTENT_WIDTH * 0.28 },
      { header: labels.cultivatedAreaLabel, width: CONTENT_WIDTH * 0.16 },
      { header: labels.grossRevenueLabel, width: CONTENT_WIDTH * 0.18, align: 'right' },
      { header: labels.totalCostLabel, width: CONTENT_WIDTH * 0.18, align: 'right' },
      { header: labels.netSurplusLabel, width: CONTENT_WIDTH * 0.2, align: 'right' }
    ],
    report.cycles.map((c) => [
      `${c.crop_name} (${c.plot_name})`,
      `${c.area} ${c.area_unit}`,
      formatPdfMoney(c.net_revenue_paise, lang),
      formatPdfMoney(c.total_cost_paise, lang),
      formatPdfMoney(c.net_surplus_paise, lang)
    ]),
    [
      `${labels.totalLabel} (${report.cycles.length})`,
      '',
      formatPdfMoney(report.totals.net_revenue_paise, lang),
      formatPdfMoney(report.totals.total_cost_paise, lang),
      formatPdfMoney(report.totals.net_surplus_paise, lang)
    ]
  );

  if (report.costs_by_category.length > 0) {
    if (y + 80 > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    drawMixedText(doc, labels.operatingExpenditureTitle, MARGIN_PT, y, {
      size: 10.5,
      bold: true
    });
    y += 16;

    y = drawTable(
      doc,
      y,
      [
        { header: labels.colCategory, width: CONTENT_WIDTH * 0.44 },
        { header: labels.colGroup, width: CONTENT_WIDTH * 0.2 },
        { header: labels.colSharePct, width: CONTENT_WIDTH * 0.14, align: 'right' },
        { header: labels.colAmount, width: CONTENT_WIDTH * 0.22, align: 'right' }
      ],
      report.costs_by_category.map((c) => [
        c.category_name,
        c.group,
        `${c.share_pct.toFixed(1)}%`,
        formatPdfMoney(c.total_paise, lang)
      ]),
      [labels.totalLabel, '', '100.0%', formatPdfMoney(report.totals.total_cost_paise, lang)]
    );
  }

  const readyYieldCycles = report.cycles.filter((c) => c.yield_estimate?.status === 'ready');
  if (readyYieldCycles.length > 0) {
    if (y + 90 > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      y = MARGIN_PT;
    }
    drawMixedText(doc, 'Estimated harvest (Indicative estimate, +/-15% range)', MARGIN_PT, y, {
      size: 10.5,
      bold: true
    });
    y += 16;

    for (const c of readyYieldCycles) {
      const est = c.yield_estimate!;
      if (y + 44 > PAGE_BOTTOM_LIMIT) {
        doc.addPage();
        y = MARGIN_PT;
      }
      const lineTitle = `${c.crop_name} (${c.plot_name}): ${toLocaleDigits(
        est.low_kg.toLocaleString('en-IN'),
        lang
      )}-${toLocaleDigits(est.high_kg.toLocaleString('en-IN'), lang)} kg (${toLocaleDigits(
        est.low_qtl.toLocaleString('en-IN'),
        lang
      )}-${toLocaleDigits(est.high_qtl.toLocaleString('en-IN'), lang)} qtl; expected ${toLocaleDigits(
        est.expected_kg.toLocaleString('en-IN'),
        lang
      )} kg)`;
      const titleH = drawMixedText(doc, lineTitle, MARGIN_PT, y, {
        size: 9.5,
        bold: true,
        color: '#10201A',
        width: CONTENT_WIDTH
      });
      y += titleH + 2;
      const basisText = est.basis_line[lang] || est.basis_line.en;
      const basisH = drawMixedText(doc, basisText, MARGIN_PT, y, {
        size: 8.5,
        color: '#55655C',
        width: CONTENT_WIDTH
      });
      y += basisH + 6;
    }
  }

  return finalizeFootersAndToBuffer(doc, labels, labels.bankCertificationNote);
}

export async function generateCycleBankIncomePdfBuffer(
  report: CycleBankIncomeReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm.village, report.farm.district].filter(Boolean).join(', ');
  const cropDisplay = pickLocalizedName(report.cycle.crop_names, lang, report.cycle.crop_name);
  const periodStr = `${formatPdfDate(report.period_covered.from, lang)} - ${formatPdfDate(
    report.period_covered.to,
    lang
  )}`;
  const areaStr = `${formatPdfDigits(report.cycle.area_acres, lang)} ${labels.acresUnitLabel} (${formatPdfDigits(
    report.cycle.area_hectares,
    lang
  )} ${labels.hectaresUnitLabel})`;
  const attestStr =
    report.attestation.state === 'attested'
      ? labels.attestedBothPartiesLabel
      : report.attestation.state === 'pending'
        ? labels.awaitingPartnerConfirmationLabel
        : report.attestation.state === 'disputed'
          ? labels.disputedSettlementLabel
          : labels.soleProprietorLabel;

  // Strict Black & White Print-Safe Header (no colour, no emoji)
  let y = MARGIN_PT;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 46).strokeColor('#000000').lineWidth(1.2).stroke();
  drawMixedText(doc, `${APP_NAME.toUpperCase()}  |  ${labels.bankIncomeTitle}`, MARGIN_PT + 10, y + 7, {
    size: 11.5,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 20,
    lineBreak: false
  });
  drawMixedText(
    doc,
    `${labels.bankIncomeSubtitle}  |  ${labels.financialYearLabel}: ${formatPdfDigits(
      report.crop_year,
      lang
    )} (${periodStr})`,
    MARGIN_PT + 10,
    y + 25,
    { size: 8, color: '#333333', width: CONTENT_WIDTH - 20, lineBreak: false }
  );
  y += 54;

  // Metadata 2x2 grid in B&W
  const metaH = 54;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, metaH).strokeColor('#999999').lineWidth(0.6).stroke();
  const halfW = CONTENT_WIDTH / 2;
  doc
    .moveTo(MARGIN_PT + halfW, y)
    .lineTo(MARGIN_PT + halfW, y + metaH)
    .strokeColor('#CCCCCC')
    .lineWidth(0.5)
    .stroke();
  drawMixedText(
    doc,
    `${labels.farmVillageLabel}: ${report.farm.name}${farmLoc ? `, ${farmLoc}` : ''}`,
    MARGIN_PT + 8,
    y + 6,
    { size: 8.2, bold: true, color: '#000000', width: halfW - 14, lineBreak: false }
  );
  drawMixedText(
    doc,
    `${labels.applicantFarmerLabel}: ${report.farm.farmer_name} (${report.farm.farmer_phone || '-'})`,
    MARGIN_PT + 8,
    y + 20,
    { size: 8, color: '#111111', width: halfW - 14, lineBreak: false }
  );
  drawMixedText(
    doc,
    `${labels.attestationStateLabel}: ${attestStr}`,
    MARGIN_PT + 8,
    y + 34,
    { size: 8, bold: true, color: '#000000', width: halfW - 14, lineBreak: false }
  );

  drawMixedText(
    doc,
    `${labels.plotLabel}: ${report.cycle.plot_name}  |  ${labels.cropLabel}: ${cropDisplay}`,
    MARGIN_PT + halfW + 8,
    y + 6,
    { size: 8.2, bold: true, color: '#000000', width: halfW - 14, lineBreak: false }
  );
  drawMixedText(doc, `${labels.cultivatedAreaLabel}: ${areaStr}`, MARGIN_PT + halfW + 8, y + 20, {
    size: 8,
    color: '#111111',
    width: halfW - 14,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.periodLabel}: ${periodStr}`, MARGIN_PT + halfW + 8, y + 34, {
    size: 8,
    color: '#333333',
    width: halfW - 14,
    lineBreak: false
  });
  y += metaH + 8;

  // Revenue / Cost / Net Profit B&W KPI row
  const kpiH = 38;
  const thirdW = CONTENT_WIDTH / 3;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, kpiH).fill('#F5F5F5');
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, kpiH).strokeColor('#000000').lineWidth(0.8).stroke();
  const kpis = [
    { label: labels.grossRevenueLabel, value: formatPdfMoney(report.gross_revenue_paise, lang) },
    { label: labels.totalCostLabel, value: formatPdfMoney(report.total_cost_paise, lang) },
    { label: labels.netSurplusLabel, value: formatPdfMoney(report.net_profit_paise, lang) }
  ];
  kpis.forEach((k, idx) => {
    const kx = MARGIN_PT + idx * thirdW + 8;
    drawMixedText(doc, k.label, kx, y + 6, {
      size: 7.5,
      color: '#333333',
      width: thirdW - 14,
      lineBreak: false
    });
    drawMixedText(doc, k.value, kx, y + 18, {
      size: 10.5,
      bold: true,
      color: '#000000',
      width: thirdW - 14,
      lineBreak: false
    });
  });
  y += kpiH + 10;

  // Itemised costs by category
  drawMixedText(doc, labels.operatingExpenditureTitle, MARGIN_PT, y, {
    size: 9.5,
    bold: true,
    color: '#000000'
  });
  y += 14;

  const compactCats = compactCategoriesForSinglePage(report.costs_by_category, lang, 7);
  y = drawBwSectionTable(
    doc,
    y,
    [
      { header: labels.colCategory, width: CONTENT_WIDTH * 0.44 },
      { header: labels.colGroup, width: CONTENT_WIDTH * 0.2 },
      { header: labels.colSharePct, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.colAmount, width: CONTENT_WIDTH * 0.22, align: 'right' }
    ],
    compactCats.length > 0
      ? compactCats.map((c) => [
          c.label,
          c.group,
          `${formatPdfDigits(c.sharePct.toFixed(1), lang)}%`,
          formatPdfMoney(c.totalPaise, lang)
        ])
      : [['-', '-', `${formatPdfDigits('0.0', lang)}%`, formatPdfMoney(0, lang)]],
    [
      labels.totalLabel,
      '',
      `${formatPdfDigits('100.0', lang)}%`,
      formatPdfMoney(report.total_cost_paise, lang)
    ]
  );

  // Estimated Harvest block (only when ready)
  if (report.yield_estimate?.status === 'ready') {
    const est = report.yield_estimate;
    const estBoxH = 38;
    doc.rect(MARGIN_PT, y, CONTENT_WIDTH, estBoxH).strokeColor('#888888').lineWidth(0.6).stroke();
    const estText = `${labels.estimatedHarvestLabel}: ${formatPdfDigits(
      est.low_kg.toLocaleString('en-IN'),
      lang
    )}-${formatPdfDigits(est.high_kg.toLocaleString('en-IN'), lang)} kg (${formatPdfDigits(
      est.low_qtl.toLocaleString('en-IN'),
      lang
    )}-${formatPdfDigits(est.high_qtl.toLocaleString('en-IN'), lang)} qtl)`;
    drawMixedText(doc, estText, MARGIN_PT + 8, y + 6, {
      size: 8.5,
      bold: true,
      color: '#000000',
      width: CONTENT_WIDTH - 16,
      lineBreak: false
    });
    const basisLine = est.basis_line[lang] || est.basis_line.en;
    drawMixedText(doc, basisLine, MARGIN_PT + 8, y + 20, {
      size: 7.8,
      color: '#333333',
      width: CONTENT_WIDTH - 16
    });
    y += estBoxH + 8;
  }

  // Credit-Readiness Band + Mandatory Disclaimer (B&W)
  const cr = report.credit_readiness;
  const crTitle =
    cr.status === 'ready' && cr.score !== null
      ? `${labels.creditReadinessLabel}: ${cr.band_label} (${formatPdfDigits(
          cr.band_range,
          lang
        )} | ${formatPdfDigits(cr.score, lang)}/${formatPdfDigits(cr.max_score, lang)})`
      : `${labels.creditReadinessLabel}: ${cr.band_label}`;
  const crBoxH = 44;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, crBoxH).strokeColor('#888888').lineWidth(0.6).stroke();
  drawMixedText(doc, crTitle, MARGIN_PT + 8, y + 6, {
    size: 8.5,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 16,
    lineBreak: false
  });
  drawMixedText(doc, cr.disclaimer, MARGIN_PT + 8, y + 20, {
    size: 7.4,
    color: '#333333',
    width: CONTENT_WIDTH - 16
  });
  y += crBoxH + 10;

  // Verification QR + Support Contact + Signature (compact single bottom block)
  const verifyUrl = buildStatementVerifyUrl(report.head_hash);
  const qrPng = await generateQrPngBuffer(verifyUrl, true);
  const qrY = Math.min(y, A4_HEIGHT - 122);
  doc.rect(MARGIN_PT, qrY, CONTENT_WIDTH, 68).strokeColor('#000000').lineWidth(0.6).stroke();
  doc.image(qrPng, MARGIN_PT + 6, qrY + 6, { width: 56, height: 56 });
  const textX = MARGIN_PT + 70;
  drawMixedText(doc, labels.scanQrToVerifyLabel, textX, qrY + 8, {
    size: 8.2,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 220,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.hashChainLabel}: /verify/${report.head_hash.slice(0, 18)}...`, textX, qrY + 22, {
    size: 7.2,
    color: '#333333',
    width: CONTENT_WIDTH - 220,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.supportContactLabel}: ${report.support_contact}`, textX, qrY + 35, {
    size: 7.6,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 220,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.farmerSignature}: ${report.farm.farmer_name}`, MARGIN_PT + CONTENT_WIDTH - 148, qrY + 46, {
    size: 7.6,
    bold: true,
    color: '#000000',
    width: 140,
    align: 'right',
    lineBreak: false
  });

  return finalizeFootersAndToBuffer(doc, labels, labels.bankCertificationNote, true);
}

export async function generateInsuranceClaimPdfBuffer(
  report: InsuranceClaimReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm.village, report.farm.district].filter(Boolean).join(', ');
  const cropDisplay = pickLocalizedName(report.cycle.crop_names, lang, report.cycle.crop_name);
  const areaStr = `${formatPdfDigits(report.cycle.area_acres, lang)} ${labels.acresUnitLabel} (${formatPdfDigits(
    report.cycle.area_hectares,
    lang
  )} ${labels.hectaresUnitLabel})`;

  let y = MARGIN_PT;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 46).strokeColor('#000000').lineWidth(1.2).stroke();
  drawMixedText(doc, `${APP_NAME.toUpperCase()}  |  ${labels.insuranceClaimTitle}`, MARGIN_PT + 10, y + 7, {
    size: 11.5,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 20,
    lineBreak: false
  });
  drawMixedText(
    doc,
    `${labels.cropLabel}: ${cropDisplay} (${report.cycle.plot_name ?? '-'})  |  ${labels.damageDateLabel}: ${formatPdfDate(
      report.damage_date,
      lang
    )}`,
    MARGIN_PT + 10,
    y + 25,
    { size: 8, color: '#333333', width: CONTENT_WIDTH - 20, lineBreak: false }
  );
  y += 54;

  // Farm, Plot, Sowing Date & Area Grid
  const metaH = 44;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, metaH).strokeColor('#999999').lineWidth(0.6).stroke();
  const halfW = CONTENT_WIDTH / 2;
  drawMixedText(
    doc,
    `${labels.farmVillageLabel}: ${report.farm.name}${farmLoc ? `, ${farmLoc}` : ''}`,
    MARGIN_PT + 8,
    y + 6,
    { size: 8.2, bold: true, color: '#000000', width: halfW - 14, lineBreak: false }
  );
  drawMixedText(
    doc,
    `${labels.applicantFarmerLabel}: ${report.farm.farmer_name} (${report.farm.farmer_phone || '-'})`,
    MARGIN_PT + 8,
    y + 22,
    { size: 8, color: '#111111', width: halfW - 14, lineBreak: false }
  );
  drawMixedText(
    doc,
    `${labels.plotLabel}: ${report.cycle.plot_name ?? '-'}  |  ${labels.sowingDateLabel}: ${formatPdfDate(
      report.cycle.planting_date,
      lang
    )}`,
    MARGIN_PT + halfW + 8,
    y + 6,
    { size: 8, bold: true, color: '#000000', width: halfW - 14, lineBreak: false }
  );
  drawMixedText(doc, `${labels.cultivatedAreaLabel}: ${areaStr}`, MARGIN_PT + halfW + 8, y + 22, {
    size: 8,
    color: '#111111',
    width: halfW - 14,
    lineBreak: false
  });
  y += metaH + 8;

  // Loss / Revenue / Costs Strip
  const kpiH = 38;
  const quarterW = CONTENT_WIDTH / 4;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, kpiH).fill('#F5F5F5');
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, kpiH).strokeColor('#000000').lineWidth(0.8).stroke();
  const insKpis = [
    { label: labels.costsIncurredLabel, value: formatPdfMoney(report.costs_incurred_paise, lang) },
    { label: labels.expectedRevenueLabel, value: formatPdfMoney(report.expected_revenue_paise, lang) },
    { label: labels.realisedRevenueLabel, value: formatPdfMoney(report.realised_revenue_paise, lang) },
    { label: labels.estimatedLossLabel, value: formatPdfMoney(report.estimated_loss_paise, lang) }
  ];
  insKpis.forEach((k, idx) => {
    const kx = MARGIN_PT + idx * quarterW + 6;
    drawMixedText(doc, k.label, kx, y + 6, {
      size: 7.2,
      color: '#333333',
      width: quarterW - 10,
      lineBreak: false
    });
    drawMixedText(doc, k.value, kx, y + 18, {
      size: 9.5,
      bold: true,
      color: '#000000',
      width: quarterW - 10,
      lineBreak: false
    });
  });
  y += kpiH + 8;

  // Farmer Damage Description box
  const descBoxH = 44;
  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, descBoxH).strokeColor('#888888').lineWidth(0.7).stroke();
  drawMixedText(doc, labels.damageDescriptionLabel, MARGIN_PT + 8, y + 6, {
    size: 7.8,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 16,
    lineBreak: false
  });
  drawMixedText(doc, report.damage_description, MARGIN_PT + 8, y + 19, {
    size: 8.5,
    color: '#111111',
    width: CONTENT_WIDTH - 16
  });
  y += descBoxH + 8;

  // Costs Incurred to Date by Category
  drawMixedText(doc, labels.operatingExpenditureTitle, MARGIN_PT, y, {
    size: 9.5,
    bold: true,
    color: '#000000'
  });
  y += 14;

  const compactInsCats = compactCategoriesForSinglePage(report.expenses_by_category, lang, 7);
  y = drawBwSectionTable(
    doc,
    y,
    [
      { header: labels.colCategory, width: CONTENT_WIDTH * 0.44 },
      { header: labels.colGroup, width: CONTENT_WIDTH * 0.2 },
      { header: labels.colSharePct, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.colAmount, width: CONTENT_WIDTH * 0.22, align: 'right' }
    ],
    compactInsCats.length > 0
      ? compactInsCats.map((c) => [
          c.label,
          c.group,
          `${formatPdfDigits(c.sharePct.toFixed(1), lang)}%`,
          formatPdfMoney(c.totalPaise, lang)
        ])
      : [['-', '-', `${formatPdfDigits('0.0', lang)}%`, formatPdfMoney(0, lang)]],
    [
      labels.totalLabel,
      '',
      `${formatPdfDigits('100.0', lang)}%`,
      formatPdfMoney(report.costs_incurred_paise, lang)
    ]
  );

  // Estimated Harvest with basis line (when available)
  if (report.yield_estimate?.status === 'ready') {
    const est = report.yield_estimate;
    const estBoxH = 38;
    doc.rect(MARGIN_PT, y, CONTENT_WIDTH, estBoxH).strokeColor('#888888').lineWidth(0.6).stroke();
    const estText = `${labels.estimatedHarvestLabel}: ${formatPdfDigits(
      est.low_kg.toLocaleString('en-IN'),
      lang
    )}-${formatPdfDigits(est.high_kg.toLocaleString('en-IN'), lang)} kg (${formatPdfDigits(
      est.low_qtl.toLocaleString('en-IN'),
      lang
    )}-${formatPdfDigits(est.high_qtl.toLocaleString('en-IN'), lang)} qtl)`;
    drawMixedText(doc, estText, MARGIN_PT + 8, y + 6, {
      size: 8.5,
      bold: true,
      color: '#000000',
      width: CONTENT_WIDTH - 16,
      lineBreak: false
    });
    const basisLine = est.basis_line[lang] || est.basis_line.en;
    drawMixedText(doc, basisLine, MARGIN_PT + 8, y + 20, {
      size: 7.8,
      color: '#333333',
      width: CONTENT_WIDTH - 16
    });
    y += estBoxH + 8;
  }

  // QR Verification + Support Contact + Farmer Signature
  const verifyUrl = buildStatementVerifyUrl(report.head_hash);
  const qrPng = await generateQrPngBuffer(verifyUrl, true);
  const qrY = Math.min(y, A4_HEIGHT - 122);
  doc.rect(MARGIN_PT, qrY, CONTENT_WIDTH, 68).strokeColor('#000000').lineWidth(0.6).stroke();
  doc.image(qrPng, MARGIN_PT + 6, qrY + 6, { width: 56, height: 56 });
  const textX = MARGIN_PT + 70;
  drawMixedText(doc, labels.scanQrToVerifyLabel, textX, qrY + 8, {
    size: 8.2,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 220,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.hashChainLabel}: /verify/${report.head_hash.slice(0, 18)}...`, textX, qrY + 22, {
    size: 7.2,
    color: '#333333',
    width: CONTENT_WIDTH - 220,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.supportContactLabel}: ${report.support_contact}`, textX, qrY + 35, {
    size: 7.6,
    bold: true,
    color: '#000000',
    width: CONTENT_WIDTH - 220,
    lineBreak: false
  });
  drawMixedText(doc, `${labels.farmerSignature}: ${report.farm.farmer_name}`, MARGIN_PT + CONTENT_WIDTH - 148, qrY + 46, {
    size: 7.6,
    bold: true,
    color: '#000000',
    width: 140,
    align: 'right',
    lineBreak: false
  });

  return finalizeFootersAndToBuffer(doc, labels, undefined, true);
}

export async function generateSeasonComparisonPdfBuffer(
  report: SeasonComparisonReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  let y = drawDocumentHeader(doc, {
    farmName: report.farm?.name ?? APP_NAME,
    farmLocation: farmLoc,
    title: labels.seasonComparisonTitle,
    subtitle: `${report.crop_name} (${report.plot_name})  •  ${report.year_a} vs ${report.year_b}`
  });

  const metricNameMap: Record<SeasonComparisonReport['metrics'][number]['key'], string> = {
    harvest_kg: labels.harvestedWeightLabel,
    total_cost_paise: labels.totalCostLabel,
    net_revenue_paise: labels.netRevenueLabel,
    net_profit_paise: labels.netSurplusLabel,
    cost_per_kg_paise: labels.costPerKgLabel
  };

  y = drawTable(
    doc,
    y,
    [
      { header: labels.metricLabel, width: CONTENT_WIDTH * 0.34 },
      { header: `${labels.priorYearLabel} (${report.year_a})`, width: CONTENT_WIDTH * 0.2, align: 'right' },
      { header: `${labels.currentYearLabel} (${report.year_b})`, width: CONTENT_WIDTH * 0.2, align: 'right' },
      { header: labels.deltaLabel, width: CONTENT_WIDTH * 0.26, align: 'right' }
    ],
    report.metrics.map((m) => {
      const fmtVal = (v: number) => (m.is_money ? formatPdfMoney(v, lang) : `${v} kg`);
      const sign = m.delta_val > 0 ? '+' : '';
      const pctStr = m.delta_pct !== null ? ` (${m.delta_pct > 0 ? '+' : ''}${m.delta_pct}%)` : '';
      return [
        metricNameMap[m.key],
        fmtVal(m.year_a_val),
        fmtVal(m.year_b_val),
        `${sign}${fmtVal(m.delta_val)}${pctStr}`
      ];
    })
  );

  doc.rect(MARGIN_PT, y, CONTENT_WIDTH, 44).fill('#EEF5F0');
  drawMixedText(doc, report.summary_sentence, MARGIN_PT + 12, y + 14, {
    size: 10.5,
    bold: true,
    color: '#1F5B3A',
    width: CONTENT_WIDTH - 24
  });

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateBulkCyclesPdfBuffer(
  payload: BulkAllCyclesReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  assertEnglishPdfOnly(lang);
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const farmLoc = [payload.farm?.village, payload.farm?.district].filter(Boolean).join(', ');
  const tocStartY = drawDocumentHeader(doc, {
    farmName: payload.farm?.name ?? APP_NAME,
    farmLocation: farmLoc,
    title: labels.bulkCyclesTitle,
    subtitle: `${labels.contentsPageTitle}  •  ${payload.cycles.length} cycles`
  });

  if (payload.cycles.length === 0) {
    drawMixedText(doc, labels.noExpensesTitle, MARGIN_PT, tocStartY + 10, {
      size: 10,
      color: '#55655C'
    });
    return finalizeFootersAndToBuffer(doc, labels);
  }

  const tocEntries: Array<{
    index: number;
    title: string;
    status: string;
    cost: string;
    revenue: string;
    net: string;
    pageNum: number;
  }> = [];

  for (let i = 0; i < payload.cycles.length; i += 1) {
    const cycleReport = payload.cycles[i]!;
    doc.addPage();
    const startPageNum = doc.bufferedPageRange().count;
    await appendCyclePnlToDoc(doc, cycleReport, labels, lang, false);
    tocEntries.push({
      index: i + 1,
      title: `${cycleReport.cycle.crop_name}${cycleReport.cycle.plot_name ? ` (${cycleReport.cycle.plot_name})` : ''}`,
      status: cycleReport.cycle.season_label || cycleReport.cycle.status,
      cost: formatPdfMoney(cycleReport.total_cost_paise, lang),
      revenue: formatPdfMoney(cycleReport.net_revenue_paise, lang),
      net: formatPdfMoney(cycleReport.gross_profit_paise, lang),
      pageNum: startPageNum
    });
  }

  doc.switchToPage(0);
  drawTable(
    doc,
    tocStartY,
    [
      { header: '#', width: CONTENT_WIDTH * 0.06 },
      { header: labels.cycleTitleCol, width: CONTENT_WIDTH * 0.28 },
      { header: labels.statusLabel, width: CONTENT_WIDTH * 0.16 },
      { header: labels.totalCostLabel, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.netRevenueLabel, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.grossProfitLabel, width: CONTENT_WIDTH * 0.14, align: 'right' },
      { header: labels.pageNumberCol, width: CONTENT_WIDTH * 0.08, align: 'right' }
    ],
    tocEntries.slice(0, 24).map((e) => [
      String(e.index),
      e.title,
      e.status,
      e.cost,
      e.revenue,
      e.net,
      String(e.pageNum)
    ])
  );

  return finalizeFootersAndToBuffer(doc, labels);
}

export async function generateCreditProfilePdfBuffer(
  profile: CreditProfileReadyResult,
  lang: ReportLang,
  customLabels?: unknown
): Promise<Buffer> {
  const labels = resolveReportLabels(lang, customLabels);
  const doc = createDocContext();

  const titleByLang: Record<ReportLang, string> = {
    en: 'Indicative Farm Record & Credit-Readiness Profile',
    mr: 'शेत नोंद आणि पत-सज्जता सूचक विवरण',
    hi: 'खेत रिकॉर्ड और ऋण-तैयारी संकेतक विवरण'
  };
  const periodWord: Record<ReportLang, string> = {
    en: 'Record period',
    mr: 'नोंद कालावधी',
    hi: 'रिकॉर्ड अवधि'
  };
  const closedWord: Record<ReportLang, string> = {
    en: 'closed cycles',
    mr: 'पूर्ण हंगाम',
    hi: 'बंद फसल चक्र'
  };
  const contactWord: Record<ReportLang, string> = {
    en: 'Farmer / Contact',
    mr: 'शेतकरी / संपर्क',
    hi: 'किसान / संपर्क'
  };

  const farmLoc = [profile.farm.village, profile.farm.district].filter(Boolean).join(', ');
  let y = drawDocumentHeader(doc, {
    farmName: profile.farm.name || APP_NAME,
    farmLocation: farmLoc,
    title: titleByLang[lang],
    subtitle: `${periodWord[lang]}: ${profile.period.from} to ${profile.period.to}  •  ${profile.period.closed_cycles_count} ${closedWord[lang]}`
  });

  // Band + Score summary box (never displays bare score without band)
  doc.roundedRect(MARGIN_PT, y, CONTENT_WIDTH, 42, 6).fill('#EEF5F0');
  drawMixedText(doc, profile.score_with_band, MARGIN_PT + 14, y + 11, {
    size: 14,
    bold: true,
    color: '#1F5B3A',
    width: CONTENT_WIDTH - 28
  });
  drawMixedText(
    doc,
    `${labels.generatedOn}: ${formatPdfDate(profile.generated_at, lang)}`,
    MARGIN_PT + 14,
    y + 29,
    {
      size: 8,
      color: '#47594F',
      width: CONTENT_WIDTH - 28
    }
  );
  y += 52;

  // Six factor rows with visual bar and plain explanation
  for (const factor of profile.factors) {
    const rowH = 52;
    doc
      .roundedRect(MARGIN_PT, y, CONTENT_WIDTH, rowH, 5)
      .fillAndStroke('#FAF8F3', '#E8E0D2');

    drawMixedText(doc, factor.name, MARGIN_PT + 10, y + 7, {
      size: 10,
      bold: true,
      color: '#10201A',
      width: CONTENT_WIDTH - 110
    });

    const ptsText = `${formatPdfDigits(factor.points, lang)} / ${formatPdfDigits(factor.max_points, lang)}`;
    drawMixedText(doc, ptsText, MARGIN_PT + CONTENT_WIDTH - 95, y + 7, {
      size: 10,
      bold: true,
      color: '#1F5B3A',
      width: 85,
      align: 'right'
    });

    const barW = CONTENT_WIDTH - 20;
    const fillRatio =
      factor.max_points > 0 ? Math.max(0, Math.min(1, factor.points / factor.max_points)) : 0;
    doc.roundedRect(MARGIN_PT + 10, y + 22, barW, 6, 3).fill('#E8E0D2');
    if (fillRatio > 0) {
      doc
        .roundedRect(MARGIN_PT + 10, y + 22, Math.max(4, Math.round(barW * fillRatio)), 6, 3)
        .fill('#1F5B3A');
    }

    drawMixedText(doc, factor.explanation, MARGIN_PT + 10, y + 32, {
      size: 8.5,
      color: '#3F4F46',
      width: CONTENT_WIDTH - 20
    });

    y += rowH + 6;
  }

  y += 4;
  // Mandatory disclaimer box (renders active language + canonical English wording when non-English)
  const showEnglishAlongside = lang !== 'en';
  const disclaimerH = showEnglishAlongside ? 70 : 48;
  doc
    .roundedRect(MARGIN_PT, y, CONTENT_WIDTH, disclaimerH, 5)
    .fillAndStroke('#FFF8EE', '#D9A760');
  drawMixedText(doc, profile.disclaimer, MARGIN_PT + 10, y + 8, {
    size: 8.5,
    bold: true,
    color: '#6C3D0C',
    width: CONTENT_WIDTH - 20
  });
  if (showEnglishAlongside) {
    drawMixedText(doc, profile.disclaimer_all.en, MARGIN_PT + 10, y + 38, {
      size: 8,
      color: '#6C3D0C',
      width: CONTENT_WIDTH - 20
    });
  }
  y += disclaimerH + 10;

  // Contact line
  const contactParts = [
    profile.farm.owner_name,
    profile.farm.owner_phone,
    profile.farm.support_email
  ].filter(Boolean);
  drawMixedText(doc, `${contactWord[lang]}: ${contactParts.join('  •  ')}`, MARGIN_PT, y, {
    size: 8.5,
    bold: true,
    color: '#3F4F46',
    width: CONTENT_WIDTH
  });

  return finalizeFootersAndToBuffer(doc, labels);
}
