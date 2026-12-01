import { z } from 'zod';

export type ReportLang = 'en' | 'mr';

export const REPORT_LABEL_KEYS = [
  'farmHeaderSubtitle',
  'cyclePnlTitle',
  'partnerStatementTitle',
  'workerStatementTitle',
  'receivablesTitle',
  'generatedOn',
  'pageOf',
  'periodLabel',
  'allDatesLabel',
  'cropLabel',
  'seasonLabel',
  'statusLabel',
  'netRevenueLabel',
  'grossRevenueLabel',
  'deductionsLabel',
  'totalCostLabel',
  'grossProfitLabel',
  'harvestedWeightLabel',
  'costPerKgLabel',
  'breakEvenRateLabel',
  'categoryGroupBreakdownTitle',
  'categoryBreakdownTitle',
  'colGroup',
  'colCategory',
  'colSharePct',
  'colAmount',
  'partnerSplitTitle',
  'farmerShareLabel',
  'partnerShareLabel',
  'revenueShareLabel',
  'expenseShareLabel',
  'netResultLabel',
  'noExpensesTitle',
  'noExpensesHint',
  'partnerLabel',
  'openingBalanceLabel',
  'closingBalanceLabel',
  'closingStatementLabel',
  'totalDebitLabel',
  'totalCreditLabel',
  'colDate',
  'colNarration',
  'colDebit',
  'colCredit',
  'colBalance',
  'workerLabel',
  'wageTypeLabel',
  'baseRateLabel',
  'daysWorkedLabel',
  'earnedLabel',
  'paidLabel',
  'attendanceSectionTitle',
  'paymentsSectionTitle',
  'colCrop',
  'colEmployer',
  'colUnits',
  'colMode',
  'colType',
  'totalOutstandingLabel',
  'colBuyer',
  'col0_15',
  'col16_30',
  'col31_60',
  'col60Plus',
  'noReceivablesMessage',
  'farmerSignature',
  'partnerSignature',
  'workerSignature',
  'settledBadge',
  'totalLabel'
] as const;

export type ReportLabelKey = (typeof REPORT_LABEL_KEYS)[number];
export type ReportLabels = Record<ReportLabelKey, string>;

export const DEFAULT_REPORT_LABELS: Record<ReportLang, ReportLabels> = {
  en: {
    farmHeaderSubtitle: 'KrishiOS Farm Accounting Report',
    cyclePnlTitle: 'Crop Cycle Profit & Loss Statement',
    partnerStatementTitle: 'Partner Settlement Statement',
    workerStatementTitle: 'Worker Wage & Payment Statement',
    receivablesTitle: 'Receivables Ageing Report',
    generatedOn: 'Generated on',
    pageOf: 'Page {{page}} of {{total}}',
    periodLabel: 'Period',
    allDatesLabel: 'All dates',
    cropLabel: 'Crop Cycle',
    seasonLabel: 'Season',
    statusLabel: 'Status',
    netRevenueLabel: 'Net Revenue',
    grossRevenueLabel: 'Gross Revenue',
    deductionsLabel: 'Deductions',
    totalCostLabel: 'Total Cost',
    grossProfitLabel: 'Gross Profit',
    harvestedWeightLabel: 'Harvested Weight',
    costPerKgLabel: 'Cost per kg',
    breakEvenRateLabel: 'Break-even Rate (/kg)',
    categoryGroupBreakdownTitle: 'Cost Breakdown by Group',
    categoryBreakdownTitle: 'Expenses by Category',
    colGroup: 'Group',
    colCategory: 'Category',
    colSharePct: '% of Total',
    colAmount: 'Amount',
    partnerSplitTitle: 'Partnership Settlement Split',
    farmerShareLabel: 'Farmer',
    partnerShareLabel: 'Partner',
    revenueShareLabel: 'Revenue Share',
    expenseShareLabel: 'Expense Share',
    netResultLabel: 'Net Position',
    noExpensesTitle: 'No expenses recorded yet',
    noExpensesHint: 'Record seeds, fertiliser, labour, or transport expenses on this cycle to see the full cost analysis.',
    partnerLabel: 'Partner',
    openingBalanceLabel: 'Opening Balance',
    closingBalanceLabel: 'Closing Balance',
    closingStatementLabel: 'Closing Position',
    totalDebitLabel: 'Total Debits',
    totalCreditLabel: 'Total Credits',
    colDate: 'Date',
    colNarration: 'Narration',
    colDebit: 'Debit',
    colCredit: 'Credit',
    colBalance: 'Running Balance',
    workerLabel: 'Worker',
    wageTypeLabel: 'Wage Type',
    baseRateLabel: 'Base Rate',
    daysWorkedLabel: 'Days Worked',
    earnedLabel: 'Total Earned',
    paidLabel: 'Total Paid',
    attendanceSectionTitle: 'Approved Work Days',
    paymentsSectionTitle: 'Payments & Advances',
    colCrop: 'Crop / Work',
    colEmployer: 'Employer',
    colUnits: 'Units',
    colMode: 'Mode',
    colType: 'Type',
    totalOutstandingLabel: 'Total Outstanding',
    colBuyer: 'Buyer',
    col0_15: '0-15d',
    col16_30: '16-30d',
    col31_60: '31-60d',
    col60Plus: '60+d',
    noReceivablesMessage: 'All sales are fully collected. No overdue receivables.',
    farmerSignature: 'Farmer Signature',
    partnerSignature: 'Partner Signature',
    workerSignature: 'Worker Signature',
    settledBadge: 'Settled Cycle',
    totalLabel: 'Total'
  },
  mr: {
    farmHeaderSubtitle: 'कृषीOS शेत हिशोब अहवाल',
    cyclePnlTitle: 'पीक नफा-तोटा पत्रक (P&L)',
    partnerStatementTitle: 'भागीदार हिशोब पत्रक',
    workerStatementTitle: 'मजूर हजेरी व मजुरी पत्रक',
    receivablesTitle: 'येणे बाकी (Receivables) अहवाल',
    generatedOn: 'तयार दिनांक',
    pageOf: 'पान {{page}} / {{total}}',
    periodLabel: 'कालावधी',
    allDatesLabel: 'संपूर्ण कालावधी',
    cropLabel: 'पीक',
    seasonLabel: 'हंगाम',
    statusLabel: 'स्थिती',
    netRevenueLabel: 'निव्वळ उत्पन्न',
    grossRevenueLabel: 'एकूण विक्री',
    deductionsLabel: 'वजावट / खर्च',
    totalCostLabel: 'एकूण खर्च',
    grossProfitLabel: 'निव्वळ नफा / तोटा',
    harvestedWeightLabel: 'एकूण काढणी वजन',
    costPerKgLabel: 'प्रति किलो खर्च',
    breakEvenRateLabel: 'ब्रेक-इव्हन दर (/किलो)',
    categoryGroupBreakdownTitle: 'गटानुसार खर्च विभागणी',
    categoryBreakdownTitle: 'प्रकारानुसार खर्च तपशील',
    colGroup: 'गट',
    colCategory: 'खर्च प्रकार',
    colSharePct: 'टक्केवारी (%)',
    colAmount: 'रक्कम',
    partnerSplitTitle: 'भागीदारी हिस्सा विभागणी',
    farmerShareLabel: 'शेतकरी',
    partnerShareLabel: 'भागीदार',
    revenueShareLabel: 'उत्पन्न हिस्सा',
    expenseShareLabel: 'खर्च हिस्सा',
    netResultLabel: 'निव्वळ शिल्लक',
    noExpensesTitle: 'या पिकावर अजून खर्च नोंदवलेला नाही',
    noExpensesHint: 'संपूर्ण नफा-तोटा विश्लेषणासाठी बियाणे, खत, मजुरी किंवा वाहतूक खर्च नोंदवा.',
    partnerLabel: 'भागीदार',
    openingBalanceLabel: 'प्रारंभिक शिल्लक',
    closingBalanceLabel: 'अखेरची शिल्लक',
    closingStatementLabel: 'अंतिम हिशोब',
    totalDebitLabel: 'एकूण नावे (Debit)',
    totalCreditLabel: 'एकूण जमा (Credit)',
    colDate: 'दिनांक',
    colNarration: 'तपशील',
    colDebit: 'नावे',
    colCredit: 'जमा',
    colBalance: 'चालू शिल्लक',
    workerLabel: 'मजूर',
    wageTypeLabel: 'मजुरी प्रकार',
    baseRateLabel: 'दर',
    daysWorkedLabel: 'कामाचे दिवस',
    earnedLabel: 'एकूण कमावलेले',
    paidLabel: 'एकूण दिलेले',
    attendanceSectionTitle: 'मंजूर कामाचे दिवस',
    paymentsSectionTitle: 'दिलेली मजुरी व उचल',
    colCrop: 'पीक / काम',
    colEmployer: 'मालक / भागीदार',
    colUnits: 'प्रमाण',
    colMode: 'पद्धत',
    colType: 'प्रकार',
    totalOutstandingLabel: 'एकूण येणे बाकी',
    colBuyer: 'खरेदीदार',
    col0_15: '०-१५ दिवस',
    col16_30: '१६-३० दिवस',
    col31_60: '३१-६० दिवस',
    col60Plus: '६०+ दिवस',
    noReceivablesMessage: 'सर्व विक्रीचे पैसे प्राप्त झाले आहेत. येणे बाकी शून्य आहे.',
    farmerSignature: 'शेतकरी स्वाक्षरी',
    partnerSignature: 'भागीदार स्वाक्षरी',
    workerSignature: 'मजूर स्वाक्षरी',
    settledBadge: 'हिशोब पूर्ण (Settled)',
    totalLabel: 'एकूण'
  }
};

const labelsOverrideSchema = z.record(z.string(), z.string());

export function parseReportLang(raw: unknown): ReportLang {
  return raw === 'mr' ? 'mr' : 'en';
}

export function resolveReportLabels(lang: ReportLang, rawLabelsParam?: unknown): ReportLabels {
  const base = { ...DEFAULT_REPORT_LABELS[lang] };
  if (!rawLabelsParam) {
    return base;
  }

  let parsedObj: unknown = rawLabelsParam;
  if (typeof rawLabelsParam === 'string') {
    const trimmed = rawLabelsParam.trim();
    if (!trimmed) return base;
    try {
      parsedObj = JSON.parse(trimmed);
    } catch {
      return base;
    }
  }

  const checked = labelsOverrideSchema.safeParse(parsedObj);
  if (!checked.success) {
    return base;
  }

  for (const key of REPORT_LABEL_KEYS) {
    const candidate = checked.data[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      base[key] = candidate.trim();
    }
  }

  return base;
}
