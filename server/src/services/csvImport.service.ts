export interface RawCsvExpenseRow {
  row_number: number;
  date: string;
  category: string;
  amount: string;
  paid_by: string;
  note: string;
}

const REQUIRED_HEADERS = ['date', 'category', 'amount', 'paid_by', 'note'] as const;

function parseCsvMatrix(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export function parseExpenseImportCsv(csvText: string): {
  headerErrors: string[];
  rows: RawCsvExpenseRow[];
} {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return { headerErrors: ['CSV file is empty'], rows: [] };
  }

  const rawHeaders = (matrix[0] ?? []).map((h) => h.trim().toLowerCase());
  const indexMap = new Map<string, number>();
  rawHeaders.forEach((h, idx) => {
    if (!indexMap.has(h)) {
      indexMap.set(h, idx);
    }
  });

  const missingHeaders = REQUIRED_HEADERS.filter((req) => !indexMap.has(req));
  if (missingHeaders.length > 0) {
    return {
      headerErrors: [
        `Missing required CSV column(s): ${missingHeaders.join(', ')}. Required header: date,category,amount,paid_by,note`
      ],
      rows: []
    };
  }

  const dataRows: RawCsvExpenseRow[] = [];
  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r] ?? [];
    dataRows.push({
      row_number: r + 1,
      date: (cells[indexMap.get('date')!] ?? '').trim(),
      category: (cells[indexMap.get('category')!] ?? '').trim(),
      amount: (cells[indexMap.get('amount')!] ?? '').trim(),
      paid_by: (cells[indexMap.get('paid_by')!] ?? '').trim(),
      note: (cells[indexMap.get('note')!] ?? '').trim()
    });
  }

  if (dataRows.length === 0) {
    return { headerErrors: ['CSV contains header only and no expense rows'], rows: [] };
  }

  return { headerErrors: [], rows: dataRows };
}
