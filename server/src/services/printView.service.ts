import { APP_NAME } from '../config/brand.js';
import { resolveReportLabels, type ReportLang, type ReportLabels } from '../config/reportLabels.js';
import { getBrandLogoDataUri } from '../utils/brandAssets.js';
import { buildStatementVerifyUrl, generateQrSvgString } from '../utils/qr.js';
import { formatPdfDate, formatPdfMoney } from './pdf.service.js';
import type {
  BankIncomeReport,
  BulkAllCyclesReport,
  CyclePnlReport,
  InsuranceClaimReport,
  OrchardPdfReport,
  PartnerStatementReport,
  ReceivablesReportResult,
  SeasonComparisonReport,
  SettlementReceiptReport,
  WorkerStatementReport
} from './report.service.js';

function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface PrintColumn {
  label: string;
  align?: 'left' | 'right';
}

function renderTableHtml(
  columns: PrintColumn[],
  rows: Array<Array<string>>,
  totalRow?: Array<string>
): string {
  const ths = columns
    .map(
      (col) =>
        `<th class="${col.align === 'right' ? 'num' : 'txt'}">${escapeHtml(col.label)}</th>`
    )
    .join('');

  const bodyRows = rows
    .map((cells) => {
      const tds = cells
        .map((cell, idx) => {
          const align = columns[idx]?.align === 'right' ? 'num' : 'txt';
          return `<td class="${align}">${escapeHtml(cell)}</td>`;
        })
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');

  const tfoot = totalRow
    ? `<tfoot><tr>${totalRow
        .map((cell, idx) => {
          const align = columns[idx]?.align === 'right' ? 'num' : 'txt';
          return `<td class="${align}">${escapeHtml(cell)}</td>`;
        })
        .join('')}</tr></tfoot>`
    : '';

  return `<div class="table-wrap"><table><thead><tr>${ths}</tr></thead><tbody>${bodyRows}</tbody>${tfoot}</table></div>`;
}

function renderKpiStripHtml(items: Array<{ label: string; value: string; emphasis?: boolean }>): string {
  const cols = items
    .map(
      (item) =>
        `<div class="kpi"><div class="kpi-label">${escapeHtml(item.label)}</div><div class="kpi-val${
          item.emphasis ? ' emphasis' : ''
        }">${escapeHtml(item.value)}</div></div>`
    )
    .join('');
  return `<div class="kpi-grid">${cols}</div>`;
}

function renderBannerHtml(options: {
  farmName: string;
  farmLocation: string;
  title: string;
  subtitle: string;
}): string {
  return `<header class="brand-header">
    <div class="brand-logo-wrap">
      <img class="brand-logo" src="${getBrandLogoDataUri()}" alt="${escapeHtml(APP_NAME)}" />
    </div>
    <div class="brand-meta">
      <div class="brand-app">${escapeHtml(APP_NAME)}</div>
      <div class="farm-name">${escapeHtml(options.farmName)}</div>
      ${options.farmLocation ? `<div class="farm-loc">${escapeHtml(options.farmLocation)}</div>` : ''}
    </div>
  </header>
  <section class="doc-title-block">
    <h1>${escapeHtml(options.title)}</h1>
    ${options.subtitle ? `<p class="doc-subtitle">${escapeHtml(options.subtitle)}</p>` : ''}
  </section>`;
}

function wrapPrintDocument(options: {
  lang: ReportLang;
  title: string;
  labels: ReportLabels;
  bodyHtml: string;
  integrityLine?: string;
}): string {
  const printBtnText =
    options.lang === 'mr' ? 'प्रिंट करा / PDF म्हणून जतन करा' : 'Print / Save as PDF';
  const printHint =
    options.lang === 'mr'
      ? 'मराठी अक्षरे अचूक दिसण्यासाठी ब्राउझरमधून Print → Save as PDF वापरा.'
      : 'Use browser Print → Save as PDF for an exact archival copy.';

  return `<!doctype html>
<html lang="${options.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(options.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #FAF8F3;
      color: #10201A;
      font-family: 'Noto Sans Devanagari', 'Inter', 'Nirmala UI', 'Kohinoor Devanagari', 'Mangal', system-ui, sans-serif;
      font-size: 13px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: #10201A;
      color: #FFFFFF;
    }
    .toolbar-hint { font-size: 13px; color: #DCEBE1; }
    .print-btn {
      min-height: 44px;
      padding: 10px 18px;
      border: 0;
      border-radius: 8px;
      background: #1F5B3A;
      color: #FFFFFF;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    .print-btn:hover { background: #14492E; }
    .sheet {
      max-width: 210mm;
      margin: 18px auto;
      background: #FFFFFF;
      border: 1px solid #E5DDD0;
      border-radius: 10px;
      overflow: hidden;
      padding: 18px 22px 24px;
    }
    .brand-header {
      display: flex;
      align-items: center;
      gap: 14px;
      background: #1F5B3A;
      color: #FFFFFF;
      padding: 12px 18px;
      border-radius: 6px;
      margin-bottom: 14px;
    }
    .brand-logo-wrap {
      width: 56px;
      height: 56px;
      border-radius: 8px;
      background: #FAF8F3;
      padding: 5px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .brand-logo {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    .brand-meta { min-width: 0; }
    .brand-app { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #BCE0CB; }
    .farm-name { font-size: 18px; font-weight: 700; line-height: 1.25; }
    .farm-loc { font-size: 12px; color: #DCEBE1; margin-top: 2px; }
    .doc-title-block { margin-bottom: 14px; }
    .doc-title-block h1 { margin: 0; font-size: 19px; font-weight: 700; color: #10201A; }
    .doc-subtitle { margin: 4px 0 0; font-size: 12px; color: #55655C; }
    h2 { margin: 16px 0 8px; font-size: 14px; font-weight: 700; color: #10201A; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 8px;
      background: #FAF8F3;
      border: 1px solid #E5DDD0;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 14px;
    }
    .kpi-label { font-size: 11px; color: #55655C; }
    .kpi-val {
      font-size: 15px;
      font-weight: 600;
      color: #10201A;
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }
    .kpi-val.emphasis { font-weight: 700; }
    .callout {
      padding: 10px 14px;
      border-radius: 6px;
      margin-bottom: 14px;
      font-size: 13px;
      font-weight: 600;
      border: 1px solid #E5DDD0;
      background: #F4EFE6;
    }
    .callout.ok { background: #E9F5EE; border-color: #B7DFC7; color: #1F5B3A; }
    .callout.warn { background: #FDF3E7; border-color: #EED2A4; color: #8A5300; }
    .callout.negative { background: #FDF1EE; border-color: #E5B7AB; color: #A8492B; }
    .callout-label { font-size: 11px; font-weight: 400; color: #55655C; margin-bottom: 3px; }
    .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-bottom: 14px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 0;
      font-size: 12px;
      break-inside: avoid;
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td {
      padding: 7px 8px;
      border-bottom: 1px solid #E8E0D2;
      vertical-align: top;
    }
    th {
      background: #F4EFE6;
      border-top: 1px solid #D9CEBC;
      border-bottom: 1px solid #D9CEBC;
      font-weight: 700;
      color: #10201A;
      white-space: nowrap;
    }
    tfoot td {
      background: #EEF2EF;
      border-top: 1.5px solid #1F5B3A;
      font-weight: 700;
      color: #10201A;
    }
    .txt { text-align: left; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .signatures {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      margin-top: 26px;
      padding-top: 12px;
      border-top: 1px dashed #D9CEBC;
      color: #55655C;
      font-size: 12px;
    }
    .sig-block {
      flex: 1;
      min-width: 180px;
    }
    .sig-line {
      border-bottom: 1px solid #8A968E;
      height: 28px;
      margin-bottom: 6px;
    }
    .sig-name { font-weight: 700; color: #10201A; }
    .sig-date { font-size: 11px; color: #55655C; margin-top: 2px; }
    .qr-verify-box {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 12px;
      border: 1px solid #D9CEBC;
      border-radius: 6px;
      background: #FAF8F3;
      margin-top: 14px;
    }
    .qr-verify-box svg { width: 72px; height: 72px; flex-shrink: 0; }
    .qr-verify-meta { font-size: 11px; color: #10201A; word-break: break-all; }
    .doc-footer {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px solid #E8E0D2;
      font-size: 11px;
      color: #55655C;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
    }
    .page-break { page-break-before: always; break-before: page; margin-top: 18px; }
    .muted { color: #55655C; font-size: 12px; }
    @media screen and (max-width: 640px) {
      .sheet { margin: 8px; padding: 12px; }
      .brand-header { flex-direction: column; align-items: flex-start; padding: 10px 12px; }
      .signatures { flex-direction: column; gap: 16px; }
      .toolbar { padding: 10px 12px; }
      .print-btn { width: 100%; }
    }
    @media print {
      body { background: #FFFFFF; font-size: 11px; }
      .no-print { display: none !important; }
      .table-wrap { overflow: visible; }
      .sheet {
        margin: 0;
        border: 0;
        border-radius: 0;
        padding: 0;
        max-width: 100%;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <span class="toolbar-hint">${escapeHtml(printHint)}</span>
    <button type="button" class="print-btn" onclick="window.print()">${escapeHtml(printBtnText)}</button>
  </div>
  <main class="sheet">
    ${options.bodyHtml}
    <footer class="doc-footer">
      <span>${escapeHtml(options.labels.generatedOn)}: ${escapeHtml(formatPdfDate(new Date()))}</span>
      <span>${escapeHtml(options.integrityLine ?? options.labels.farmHeaderSubtitle)}</span>
    </footer>
  </main>
</body>
</html>`;
}

export async function renderPartnerStatementPrintHtml(
  report: PartnerStatementReport,
  lang: ReportLang,
  customLabels?: unknown
): Promise<string> {
  const labels = resolveReportLabels(lang, customLabels);
  const verifyUrl = buildStatementVerifyUrl(report.integrity.head_hash);
  const qrSvg = await generateQrSvgString(verifyUrl);
  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    report.period.from || report.period.to
      ? `${report.period.from ?? '...'} - ${report.period.to ?? '...'}`
      : labels.allDatesLabel;

  const closingText = lang === 'mr' ? report.summary_sentence_mr : report.summary_sentence;
  const methodSummaryParts = [
    report.partnership.owner_attested_method
      ? `${labels.farmerShareLabel}: ${report.partnership.owner_attested_method}`
      : '',
    report.partnership.partner_attested_method
      ? `${labels.partnerShareLabel}: ${report.partnership.partner_attested_method}`
      : ''
  ].filter(Boolean);
  const methodSuffix = methodSummaryParts.length > 0 ? ` (${methodSummaryParts.join(' | ')})` : '';
  const attestationLine =
    report.partnership.settlement_status === 'attested'
      ? `${labels.attestedBothPartiesLabel}${methodSuffix}`
      : report.partnership.settlement_status === 'disputed'
        ? `${labels.disputedSettlementLabel}: ${report.partnership.settlement_dispute_reason}${methodSuffix}`
        : `${labels.awaitingPartnerConfirmationLabel}${methodSuffix}`;
  const integrityLine = report.integrity.ok
    ? `Integrity: ${report.integrity.verified_count} entries verified, chain intact | Head: ${report.integrity.head_hash}`
    : `Integrity alert: chain broken at entry ${(report.integrity.broken_entry?.index ?? 0) + 1}`;

  const bodyHtml = [
    renderBannerHtml({
      farmName: report.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.partnerStatementTitle,
      subtitle: `${labels.partnerLabel}: ${report.partnership.partner_name}  •  ${labels.cropLabel}: ${report.cycle?.crop_name ?? '-'}  •  ${labels.periodLabel}: ${periodStr}`
    }),
    renderKpiStripHtml([
      { label: labels.totalCreditLabel, value: formatPdfMoney(report.total_credit_paise, lang) },
      { label: labels.totalDebitLabel, value: formatPdfMoney(report.total_debit_paise, lang) },
      { label: labels.closingBalanceLabel, value: formatPdfMoney(report.balance_paise, lang), emphasis: true }
    ]),
    renderTableHtml(
      [
        { label: labels.colDate },
        { label: labels.colNarration },
        { label: labels.colCredit, align: 'right' },
        { label: labels.colDebit, align: 'right' },
        { label: labels.colBalance, align: 'right' }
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
    ),
    `<div class="callout ${report.balance_paise < 0 ? 'negative' : ''}">
      <div class="callout-label">${escapeHtml(labels.closingStatementLabel)}</div>
      <div>${escapeHtml(closingText)}</div>
      <div style="margin-top:6px;font-size:12px;color:${report.balance_paise < 0 ? '#A8492B' : '#1F5B3A'};">${escapeHtml(attestationLine)}</div>
    </div>`,
    `<div class="qr-verify-box">
      ${qrSvg}
      <div class="qr-verify-meta">
        <div style="font-weight:700;">${escapeHtml(labels.scanQrToVerifyLabel)}</div>
        <div>${escapeHtml(verifyUrl)}</div>
        <div class="muted">${escapeHtml(integrityLine)}</div>
      </div>
    </div>`,
    `<div class="signatures">
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(labels.farmerSignature)}: ${escapeHtml(report.farmer_name)}</div>
        <div class="sig-date">${escapeHtml(labels.signatureDateLabel)}</div>
      </div>
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(labels.partnerSignature)}: ${escapeHtml(report.partnership.partner_name)}</div>
        <div class="sig-date">${escapeHtml(labels.signatureDateLabel)}</div>
      </div>
    </div>`
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: `${labels.partnerStatementTitle} — ${report.partnership.partner_name}`,
    labels,
    bodyHtml,
    integrityLine
  });
}

export function renderWorkerStatementPrintHtml(
  report: WorkerStatementReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    report.period.from || report.period.to
      ? `${report.period.from ?? '...'} - ${report.period.to ?? '...'}`
      : labels.allDatesLabel;

  const attendanceTable = renderTableHtml(
    [
      { label: labels.colDate },
      { label: labels.colCrop },
      { label: labels.colEmployer },
      { label: labels.colUnits, align: 'right' },
      { label: labels.colAmount, align: 'right' }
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

  const paymentsHtml =
    report.payment_rows.length > 0
      ? `<h2>${escapeHtml(labels.paymentsSectionTitle)}</h2>
         ${renderTableHtml(
           [
             { label: labels.colDate },
             { label: labels.colType },
             { label: labels.colMode },
             { label: labels.colNarration },
             { label: labels.colAmount, align: 'right' }
           ],
           report.payment_rows.map((p) => [
             formatPdfDate(p.payment_date),
             p.type,
             p.mode,
             p.notes || p.payment_ref || '-',
             formatPdfMoney(p.amount_paise, lang)
           ]),
           [labels.totalLabel, '', '', '', formatPdfMoney(report.paid_paise, lang)]
         )}`
      : '';

  const bodyHtml = [
    renderBannerHtml({
      farmName: report.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.workerStatementTitle,
      subtitle: `${labels.workerLabel}: ${report.worker.name} (${report.worker.phone})  •  ${labels.periodLabel}: ${periodStr}`
    }),
    renderKpiStripHtml([
      { label: labels.daysWorkedLabel, value: String(report.total_days) },
      { label: labels.earnedLabel, value: formatPdfMoney(report.earned_paise, lang) },
      { label: labels.paidLabel, value: formatPdfMoney(report.paid_paise, lang) },
      { label: labels.closingBalanceLabel, value: formatPdfMoney(report.balance_paise, lang), emphasis: true }
    ]),
    `<h2>${escapeHtml(labels.attendanceSectionTitle)}</h2>`,
    attendanceTable,
    paymentsHtml,
    `<div class="signatures">
      <span>${escapeHtml(labels.farmerSignature)}</span>
      <span>${escapeHtml(labels.workerSignature)}</span>
    </div>`
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: `${labels.workerStatementTitle} — ${report.worker.name}`,
    labels,
    bodyHtml
  });
}

export function renderCyclePnlPrintHtml(
  report: CyclePnlReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const cropDisplay =
    lang === 'mr' && report.cycle.crop_local_name
      ? report.cycle.crop_local_name
      : report.cycle.crop_name;

  const subParts = [
    `${labels.cropLabel}: ${cropDisplay}`,
    report.cycle.plot_name ?? '',
    report.cycle.season_label ? `${labels.seasonLabel}: ${report.cycle.season_label}` : '',
    `${labels.statusLabel}: ${report.cycle.status === 'settled' ? labels.settledBadge : report.cycle.status}`
  ].filter(Boolean);

  const kpis = renderKpiStripHtml([
    { label: labels.netRevenueLabel, value: formatPdfMoney(report.net_revenue_paise, lang) },
    { label: labels.totalCostLabel, value: formatPdfMoney(report.total_cost_paise, lang) },
    { label: labels.grossProfitLabel, value: formatPdfMoney(report.gross_profit_paise, lang), emphasis: true },
    { label: labels.costPerKgLabel, value: formatPdfMoney(report.cost_per_kg_paise, lang) }
  ]);

  let detailsHtml = '';
  if (!report.has_expenses) {
    detailsHtml = `<div class="callout">
      <div>${escapeHtml(labels.noExpensesTitle)}</div>
      <div class="muted">${escapeHtml(labels.noExpensesHint)}</div>
    </div>`;
  } else {
    detailsHtml = `<h2>${escapeHtml(labels.categoryBreakdownTitle)}</h2>
      ${renderTableHtml(
        [
          { label: labels.colCategory },
          { label: labels.colGroup },
          { label: labels.colSharePct, align: 'right' },
          { label: labels.colAmount, align: 'right' }
        ],
        report.expenses_by_category.map((c) => [
          lang === 'mr' && c.local_name ? c.local_name : c.category_name,
          c.group,
          `${c.share_pct.toFixed(1)}%`,
          formatPdfMoney(c.total_paise, lang)
        ]),
        [labels.totalLabel, '', '100.0%', formatPdfMoney(report.total_cost_paise, lang)]
      )}`;

    if (report.partner_split) {
      const ps = report.partner_split;
      detailsHtml += `<h2>${escapeHtml(labels.partnerSplitTitle)}</h2>
        ${renderTableHtml(
          [
            { label: labels.partnerLabel },
            { label: labels.revenueShareLabel, align: 'right' },
            { label: labels.expenseShareLabel, align: 'right' },
            { label: labels.netResultLabel, align: 'right' }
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
        )}`;
    }
  }

  return wrapPrintDocument({
    lang,
    title: `${labels.cyclePnlTitle} — ${cropDisplay}`,
    labels,
    bodyHtml: [
      renderBannerHtml({
        farmName: report.farm?.name ?? APP_NAME,
        farmLocation: farmLoc,
        title: labels.cyclePnlTitle,
        subtitle: subParts.join('  •  ')
      }),
      kpis,
      detailsHtml
    ].join('\n')
  });
}

export function renderReceivablesPrintHtml(
  report: ReceivablesReportResult,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');

  const tableOrEmpty =
    report.buyers.length === 0
      ? `<p class="muted">${escapeHtml(labels.noReceivablesMessage)}</p>`
      : renderTableHtml(
          [
            { label: labels.colBuyer },
            { label: labels.col0_15, align: 'right' },
            { label: labels.col16_30, align: 'right' },
            { label: labels.col31_60, align: 'right' },
            { label: labels.col60Plus, align: 'right' },
            { label: labels.colAmount, align: 'right' }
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

  return wrapPrintDocument({
    lang,
    title: labels.receivablesTitle,
    labels,
    bodyHtml: [
      renderBannerHtml({
        farmName: report.farm?.name ?? APP_NAME,
        farmLocation: farmLoc,
        title: labels.receivablesTitle,
        subtitle: `${labels.totalOutstandingLabel}: ${formatPdfMoney(report.summary.total_outstanding_paise, lang)}`
      }),
      tableOrEmpty
    ].join('\n')
  });
}

function renderOrchardBodySection(
  report: OrchardPdfReport,
  labels: ReportLabels,
  lang: ReportLang,
  addLeadingBreak: boolean
): string {
  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const cropDisplay =
    lang === 'mr' && report.cycle.crop_local_name
      ? report.cycle.crop_local_name
      : report.cycle.crop_name;

  const subtitleParts = [
    cropDisplay,
    report.cycle.variety ? report.cycle.variety : '',
    report.cycle.plot_name ? report.cycle.plot_name : '',
    report.cycle.planting_date
      ? `${labels.plantingDateLabel}: ${formatPdfDate(report.cycle.planting_date)}`
      : ''
  ].filter(Boolean);

  const { summary } = report;
  const remainingToRecover = Math.max(
    0,
    summary.lifetime.total_expenses_paise - summary.lifetime.total_revenue_paise
  );
  const breakEvenText =
    summary.break_even_year !== null
      ? labels.breakEvenReached.replace('{{year}}', String(summary.break_even_year))
      : labels.breakEvenNotReached.replace('{{amount}}', formatPdfMoney(remainingToRecover, lang));

  const yearSummaryTable =
    summary.years.length > 0
      ? renderTableHtml(
          [
            { label: labels.cropYearLabel },
            { label: labels.establishmentLabel, align: 'right' },
            { label: labels.maintenanceLabel, align: 'right' },
            { label: labels.totalCostLabel, align: 'right' },
            { label: labels.netRevenueLabel, align: 'right' },
            { label: labels.grossProfitLabel, align: 'right' },
            { label: labels.harvestedWeightLabel, align: 'right' }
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
        )
      : '';

  const cumulativeMap = new Map(
    summary.cumulative.map((c) => [c.crop_year, c.cumulative_net_paise])
  );

  const perYearSections = summary.years
    .map((yr) => {
      const yearDetails = report.year_details[yr.crop_year] ?? { categories: [], sales: [] };
      const dateSpan =
        yr.first_activity && yr.last_activity
          ? `${formatPdfDate(yr.first_activity)} - ${formatPdfDate(yr.last_activity)}`
          : labels.allDatesLabel;

      const catTable =
        yearDetails.categories.length > 0
          ? `<h2>${escapeHtml(labels.categoryBreakdownTitle)}</h2>
             ${renderTableHtml(
               [
                 { label: labels.colCategory },
                 { label: labels.colType },
                 { label: labels.colAmount, align: 'right' }
               ],
               yearDetails.categories.map((c) => [
                 lang === 'mr' && c.local_name ? c.local_name : c.category_name,
                 c.is_establishment ? labels.establishmentLabel : labels.maintenanceLabel,
                 formatPdfMoney(c.total_paise, lang)
               ]),
               [labels.totalLabel, '', formatPdfMoney(yr.total_expenses_paise, lang)]
             )}`
          : '';

      const salesTable =
        yearDetails.sales.length > 0
          ? `<h2>${escapeHtml(labels.harvestSalesTitle)}</h2>
             ${renderTableHtml(
               [
                 { label: labels.colDate },
                 { label: labels.colBuyer },
                 { label: labels.colUnits, align: 'right' },
                 { label: labels.colAmount, align: 'right' }
               ],
               yearDetails.sales.map((s) => [
                 formatPdfDate(s.sale_date),
                 s.buyer_name,
                 `${s.quantity} ${s.unit}`,
                 formatPdfMoney(s.net_paise, lang)
               ]),
               [
                 labels.totalLabel,
                 '',
                 yr.harvest_kg > 0 ? `${yr.harvest_kg} kg` : '',
                 formatPdfMoney(yr.total_revenue_paise, lang)
               ]
             )}`
          : '';

      return `<div class="page-break">
        ${renderBannerHtml({
          farmName: report.farm?.name ?? APP_NAME,
          farmLocation: farmLoc,
          title: `${cropDisplay} - ${labels.cropYearLabel} ${yr.crop_year}`,
          subtitle: `${labels.periodLabel}: ${dateSpan}`
        })}
        ${renderKpiStripHtml([
          { label: labels.totalCostLabel, value: formatPdfMoney(yr.total_expenses_paise, lang) },
          { label: labels.establishmentLabel, value: formatPdfMoney(yr.establishment_paise, lang) },
          { label: labels.maintenanceLabel, value: formatPdfMoney(yr.maintenance_paise, lang) },
          { label: labels.netRevenueLabel, value: formatPdfMoney(yr.total_revenue_paise, lang) },
          { label: labels.grossProfitLabel, value: formatPdfMoney(yr.net_paise, lang), emphasis: true },
          {
            label: labels.cumulativeNetLabel,
            value: formatPdfMoney(cumulativeMap.get(yr.crop_year) ?? yr.net_paise, lang)
          }
        ])}
        ${catTable}
        ${salesTable}
      </div>`;
    })
    .join('\n');

  return `<div${addLeadingBreak ? ' class="page-break"' : ''}>
    ${renderBannerHtml({
      farmName: report.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.orchardReportTitle,
      subtitle: subtitleParts.join(' · ')
    })}
    ${renderKpiStripHtml([
      { label: labels.totalCostLabel, value: formatPdfMoney(summary.lifetime.total_expenses_paise, lang) },
      { label: labels.netRevenueLabel, value: formatPdfMoney(summary.lifetime.total_revenue_paise, lang) },
      { label: labels.grossProfitLabel, value: formatPdfMoney(summary.lifetime.net_paise, lang), emphasis: true },
      {
        label: labels.harvestedWeightLabel,
        value: summary.lifetime.harvest_kg > 0 ? `${summary.lifetime.harvest_kg} kg` : '-'
      },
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
    ])}
    <div class="callout ${summary.break_even_year !== null ? 'ok' : 'warn'}">${escapeHtml(
      breakEvenText
    )}</div>
    <h2>${escapeHtml(labels.yearBreakdownTitle)}</h2>
    ${yearSummaryTable}
    ${perYearSections}
  </div>`;
}

export function renderOrchardPrintHtml(
  report: OrchardPdfReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const cropDisplay =
    lang === 'mr' && report.cycle.crop_local_name
      ? report.cycle.crop_local_name
      : report.cycle.crop_name;

  return wrapPrintDocument({
    lang,
    title: `${labels.orchardReportTitle} — ${cropDisplay}`,
    labels,
    bodyHtml: renderOrchardBodySection(report, labels, lang, false)
  });
}

export function renderAllOrchardsPrintHtml(
  payload: { farm: OrchardPdfReport['farm']; orchards: OrchardPdfReport[] },
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [payload.farm?.village, payload.farm?.district].filter(Boolean).join(', ');

  if (payload.orchards.length === 0) {
    return wrapPrintDocument({
      lang,
      title: labels.allOrchardsTitle,
      labels,
      bodyHtml: [
        renderBannerHtml({
          farmName: payload.farm?.name ?? APP_NAME,
          farmLocation: farmLoc,
          title: labels.allOrchardsTitle,
          subtitle: ''
        }),
        `<p class="muted">${escapeHtml(labels.noOrchardsMessage)}</p>`
      ].join('\n')
    });
  }

  return wrapPrintDocument({
    lang,
    title: labels.allOrchardsTitle,
    labels,
    bodyHtml: payload.orchards
      .map((orchard, idx) => renderOrchardBodySection(orchard, labels, lang, idx > 0))
      .join('\n')
  });
}

export function renderSettlementReceiptPrintHtml(
  receipt: SettlementReceiptReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [receipt.farm?.village, receipt.farm?.district].filter(Boolean).join(', ');
  const periodStr =
    receipt.period_from || receipt.period_to
      ? `${receipt.period_from ? formatPdfDate(receipt.period_from) : '...'} - ${receipt.period_to ? formatPdfDate(receipt.period_to) : '...'}`
      : labels.allDatesLabel;

  const isReversedDir = receipt.direction === 'partner_pays_farmer';
  const attestationText =
    receipt.settlement_status === 'attested'
      ? labels.attestedBothPartiesLabel
      : receipt.settlement_status === 'disputed'
        ? labels.disputedSettlementLabel
        : labels.awaitingPartnerConfirmationLabel;

  const directionText = lang === 'mr' ? receipt.summary_sentence_mr : receipt.summary_sentence;

  const methodParts = [
    receipt.owner_attested_method
      ? `${labels.farmerShareLabel}: ${receipt.owner_attested_method}`
      : '',
    receipt.partner_attested_method
      ? `${labels.partnerShareLabel}: ${receipt.partner_attested_method}`
      : ''
  ].filter(Boolean);
  const attestationMethodText = methodParts.join(' | ') || 'session';

  const bodyHtml = [
    renderBannerHtml({
      farmName: receipt.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.settlementReceiptTitle,
      subtitle: `${labels.receiptNoLabel}: #${receipt.receipt_id.slice(-8).toUpperCase()}  •  ${labels.colDate}: ${formatPdfDate(receipt.settled_at)}`
    }),
    `<div class="callout ${isReversedDir ? 'negative' : 'ok'}">
      <div class="callout-label">${escapeHtml(labels.amountFiguresLabel)}</div>
      <div style="font-size:20px;font-weight:700;">${escapeHtml(formatPdfMoney(receipt.amount_paise, lang))}</div>
      <div style="font-size:12px;margin-top:4px;">${escapeHtml(labels.amountWordsLabel)}: ${escapeHtml(receipt.amount_words)}</div>
      <div style="font-size:12px;margin-top:4px;">${escapeHtml(directionText)}</div>
    </div>`,
    renderTableHtml(
      [{ label: labels.colType }, { label: labels.colNarration }],
      [
        [labels.farmerShareLabel, receipt.farmer_name],
        [labels.partnerShareLabel, receipt.partner_name],
        [
          labels.cropLabel,
          `${receipt.cycle?.crop_name ?? '-'}${receipt.cycle?.season_label ? ` (${receipt.cycle.season_label})` : ''}`
        ],
        [labels.periodLabel, periodStr],
        [labels.modeLabel, receipt.mode],
        [labels.attestationStateLabel, attestationText],
        [labels.attestationMethodLabel, attestationMethodText],
        [labels.noteLabel, receipt.note || '-']
      ]
    ),
    `<div class="signatures" style="margin-top:42px;">
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(labels.farmerSignature)} (${escapeHtml(receipt.farmer_name)})</div>
        <div class="sig-date">${escapeHtml(labels.signatureDateLabel)}</div>
      </div>
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(labels.partnerSignature)} (${escapeHtml(receipt.partner_name)})</div>
        <div class="sig-date">${escapeHtml(labels.signatureDateLabel)}</div>
      </div>
    </div>`
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: `${labels.settlementReceiptTitle} — ${receipt.partner_name}`,
    labels,
    bodyHtml
  });
}

export function renderBankIncomePrintHtml(
  report: BankIncomeReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [report.farm.village, report.farm.district].filter(Boolean).join(', ');
  const attestLabel =
    report.attestation_summary.state === 'attested'
      ? labels.attestedBothPartiesLabel
      : report.attestation_summary.state === 'pending'
        ? labels.awaitingPartnerConfirmationLabel
        : report.attestation_summary.state === 'disputed'
          ? labels.disputedSettlementLabel
          : lang === 'mr'
            ? 'वैयक्तिक शेतकरी खाते (एकल)'
            : 'Sole Proprietor (Farmer-only)';

  const bodyHtml = [
    renderBannerHtml({
      farmName: report.farm.name || APP_NAME,
      farmLocation: farmLoc,
      title: labels.bankIncomeTitle,
      subtitle: `${labels.bankIncomeSubtitle}  •  ${labels.financialYearLabel}: ${report.crop_year}`
    }),
    renderKpiStripHtml([
      { label: labels.applicantFarmerLabel, value: report.farm.farmer_name },
      { label: labels.contactPhoneLabel, value: report.farm.farmer_phone || '-' },
      { label: labels.farmVillageLabel, value: farmLoc || '-' }
    ]),
    renderKpiStripHtml([
      { label: labels.grossRevenueLabel, value: formatPdfMoney(report.totals.gross_revenue_paise, lang) },
      { label: labels.totalCostLabel, value: formatPdfMoney(report.totals.total_cost_paise, lang) },
      { label: labels.netSurplusLabel, value: formatPdfMoney(report.totals.net_surplus_paise, lang), emphasis: true },
      { label: labels.attestationStateLabel, value: attestLabel }
    ]),
    `<h2>${escapeHtml(labels.cropLabel)}</h2>`,
    renderTableHtml(
      [
        { label: labels.colCrop },
        { label: labels.cultivatedAreaLabel },
        { label: labels.grossRevenueLabel, align: 'right' },
        { label: labels.totalCostLabel, align: 'right' },
        { label: labels.netSurplusLabel, align: 'right' }
      ],
      report.cycles.map((c) => [
        `${lang === 'mr' && c.crop_local_name ? c.crop_local_name : c.crop_name} (${c.plot_name})`,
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
    ),
    report.costs_by_category.length > 0
      ? `<h2>${escapeHtml(labels.operatingExpenditureTitle)}</h2>
         ${renderTableHtml(
           [
             { label: labels.colCategory },
             { label: labels.colGroup },
             { label: labels.colSharePct, align: 'right' },
             { label: labels.colAmount, align: 'right' }
           ],
           report.costs_by_category.map((c) => [
             lang === 'mr' && c.local_name ? c.local_name : c.category_name,
             c.group,
             `${c.share_pct.toFixed(1)}%`,
             formatPdfMoney(c.total_paise, lang)
           ]),
           [labels.totalLabel, '', '100.0%', formatPdfMoney(report.totals.total_cost_paise, lang)]
         )}`
      : ''
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: `${labels.bankIncomeTitle} (${report.crop_year})`,
    labels,
    bodyHtml,
    integrityLine: labels.bankCertificationNote
  });
}

export function renderInsuranceClaimPrintHtml(
  report: InsuranceClaimReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [report.farm.village, report.farm.district].filter(Boolean).join(', ');
  const cropDisplay =
    lang === 'mr' && report.cycle.crop_local_name ? report.cycle.crop_local_name : report.cycle.crop_name;

  const bodyHtml = [
    renderBannerHtml({
      farmName: report.farm.name || APP_NAME,
      farmLocation: farmLoc,
      title: labels.insuranceClaimTitle,
      subtitle: `${labels.cropLabel}: ${cropDisplay} (${report.cycle.plot_name ?? '-'})  •  ${labels.damageDateLabel}: ${formatPdfDate(report.damage_date)}`
    }),
    renderKpiStripHtml([
      { label: labels.applicantFarmerLabel, value: `${report.farm.farmer_name} (${report.farm.farmer_phone || '-'})` },
      { label: labels.cultivatedAreaLabel, value: `${report.cycle.area} ${report.cycle.area_unit}` },
      { label: labels.sowingDateLabel, value: formatPdfDate(report.cycle.planting_date) }
    ]),
    renderKpiStripHtml([
      { label: labels.costsIncurredLabel, value: formatPdfMoney(report.costs_incurred_paise, lang) },
      { label: labels.expectedRevenueLabel, value: formatPdfMoney(report.expected_revenue_paise, lang) },
      { label: labels.realisedRevenueLabel, value: formatPdfMoney(report.realised_revenue_paise, lang) },
      { label: labels.estimatedLossLabel, value: formatPdfMoney(report.estimated_loss_paise, lang), emphasis: true }
    ]),
    `<div class="callout warn">
      <div class="callout-label">${escapeHtml(labels.damageDescriptionLabel)}</div>
      <div>${escapeHtml(report.damage_description)}</div>
    </div>`,
    `<h2>${escapeHtml(labels.operatingExpenditureTitle)}</h2>`,
    renderTableHtml(
      [
        { label: labels.colCategory },
        { label: labels.colGroup },
        { label: labels.colSharePct, align: 'right' },
        { label: labels.colAmount, align: 'right' }
      ],
      report.expenses_by_category.map((c) => [
        lang === 'mr' && c.local_name ? c.local_name : c.category_name,
        c.group,
        `${c.share_pct.toFixed(1)}%`,
        formatPdfMoney(c.total_paise, lang)
      ]),
      [labels.totalLabel, '', '100.0%', formatPdfMoney(report.costs_incurred_paise, lang)]
    ),
    `<div class="signatures">
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(labels.farmerSignature)}: ${escapeHtml(report.farm.farmer_name)}</div>
        <div class="sig-date">${escapeHtml(labels.signatureDateLabel)}</div>
      </div>
    </div>`
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: `${labels.insuranceClaimTitle} — ${cropDisplay}`,
    labels,
    bodyHtml
  });
}

export function renderSeasonComparisonPrintHtml(
  report: SeasonComparisonReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [report.farm?.village, report.farm?.district].filter(Boolean).join(', ');
  const metricNameMap: Record<SeasonComparisonReport['metrics'][number]['key'], string> = {
    harvest_kg: labels.harvestedWeightLabel,
    total_cost_paise: labels.totalCostLabel,
    net_revenue_paise: labels.netRevenueLabel,
    net_profit_paise: labels.netSurplusLabel,
    cost_per_kg_paise: labels.costPerKgLabel
  };

  const bodyHtml = [
    renderBannerHtml({
      farmName: report.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.seasonComparisonTitle,
      subtitle: `${report.crop_name} (${report.plot_name})  •  ${report.year_a} vs ${report.year_b}`
    }),
    renderTableHtml(
      [
        { label: labels.metricLabel },
        { label: `${labels.priorYearLabel} (${report.year_a})`, align: 'right' },
        { label: `${labels.currentYearLabel} (${report.year_b})`, align: 'right' },
        { label: labels.deltaLabel, align: 'right' }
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
    ),
    `<div class="callout ok">${escapeHtml(
      lang === 'mr' ? report.summary_sentence_mr : report.summary_sentence
    )}</div>`
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: `${labels.seasonComparisonTitle} — ${report.crop_name}`,
    labels,
    bodyHtml
  });
}

export function renderBulkCyclesPrintHtml(
  payload: BulkAllCyclesReport,
  lang: ReportLang,
  customLabels?: unknown
): string {
  const labels = resolveReportLabels(lang, customLabels);
  const farmLoc = [payload.farm?.village, payload.farm?.district].filter(Boolean).join(', ');

  const tocTable = renderTableHtml(
    [
      { label: '#' },
      { label: labels.cycleTitleCol },
      { label: labels.statusLabel },
      { label: labels.totalCostLabel, align: 'right' },
      { label: labels.netRevenueLabel, align: 'right' },
      { label: labels.grossProfitLabel, align: 'right' }
    ],
    payload.cycles.map((c, idx) => [
      String(idx + 1),
      `${lang === 'mr' && c.cycle.crop_local_name ? c.cycle.crop_local_name : c.cycle.crop_name}${
        c.cycle.plot_name ? ` (${c.cycle.plot_name})` : ''
      }`,
      c.cycle.season_label || c.cycle.status,
      formatPdfMoney(c.total_cost_paise, lang),
      formatPdfMoney(c.net_revenue_paise, lang),
      formatPdfMoney(c.gross_profit_paise, lang)
    ])
  );

  const cycleBlocks = payload.cycles
    .map((report) => {
      const cropDisplay =
        lang === 'mr' && report.cycle.crop_local_name ? report.cycle.crop_local_name : report.cycle.crop_name;
      const cats = report.has_expenses
        ? renderTableHtml(
            [
              { label: labels.colCategory },
              { label: labels.colGroup },
              { label: labels.colSharePct, align: 'right' },
              { label: labels.colAmount, align: 'right' }
            ],
            report.expenses_by_category.map((c) => [
              lang === 'mr' && c.local_name ? c.local_name : c.category_name,
              c.group,
              `${c.share_pct.toFixed(1)}%`,
              formatPdfMoney(c.total_paise, lang)
            ]),
            [labels.totalLabel, '', '100.0%', formatPdfMoney(report.total_cost_paise, lang)]
          )
        : `<p class="muted">${escapeHtml(labels.noExpensesTitle)}</p>`;

      return `<div class="page-break">
        ${renderBannerHtml({
          farmName: report.farm?.name ?? APP_NAME,
          farmLocation: farmLoc,
          title: `${labels.cyclePnlTitle} — ${cropDisplay}`,
          subtitle: [report.cycle.plot_name, report.cycle.season_label, report.cycle.status].filter(Boolean).join(' • ')
        })}
        ${renderKpiStripHtml([
          { label: labels.netRevenueLabel, value: formatPdfMoney(report.net_revenue_paise, lang) },
          { label: labels.totalCostLabel, value: formatPdfMoney(report.total_cost_paise, lang) },
          { label: labels.grossProfitLabel, value: formatPdfMoney(report.gross_profit_paise, lang), emphasis: true }
        ])}
        ${cats}
      </div>`;
    })
    .join('\n');

  const bodyHtml = [
    renderBannerHtml({
      farmName: payload.farm?.name ?? APP_NAME,
      farmLocation: farmLoc,
      title: labels.bulkCyclesTitle,
      subtitle: `${labels.contentsPageTitle} (${payload.cycles.length})`
    }),
    tocTable,
    cycleBlocks
  ].join('\n');

  return wrapPrintDocument({
    lang,
    title: labels.bulkCyclesTitle,
    labels,
    bodyHtml
  });
}
