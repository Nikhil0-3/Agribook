import { apiClient } from './client';

export interface FarmExportCounts {
  expenses: number;
  sales: number;
  attendance: number;
  worker_payments: number;
  ledger_entries: number;
  sprays: number;
  cycles: number;
}

export interface FarmExportResult {
  filename: string;
  total_records: number;
  counts: FarmExportCounts;
}

function parseContentDispositionFilename(headerValue: unknown, fallback: string): string {
  if (typeof headerValue !== 'string') return fallback;
  const match = headerValue.match(/filename="?([^";\n]+)"?/i);
  return match?.[1]?.trim() || fallback;
}

function parseCountsHeader(rawCounts: unknown, rawTotal: unknown): {
  counts: FarmExportCounts;
  total_records: number;
} {
  const emptyCounts: FarmExportCounts = {
    expenses: 0,
    sales: 0,
    attendance: 0,
    worker_payments: 0,
    ledger_entries: 0,
    sprays: 0,
    cycles: 0
  };
  try {
    if (typeof rawCounts === 'string' && rawCounts.trim()) {
      const parsed = JSON.parse(rawCounts) as Partial<FarmExportCounts>;
      const counts: FarmExportCounts = {
        expenses: Number(parsed.expenses ?? 0),
        sales: Number(parsed.sales ?? 0),
        attendance: Number(parsed.attendance ?? 0),
        worker_payments: Number(parsed.worker_payments ?? 0),
        ledger_entries: Number(parsed.ledger_entries ?? 0),
        sprays: Number(parsed.sprays ?? 0),
        cycles: Number(parsed.cycles ?? 0)
      };
      const totalFromHeader = Number(rawTotal);
      const sum = Object.values(counts).reduce((acc, v) => acc + v, 0);
      return {
        counts,
        total_records: Number.isFinite(totalFromHeader) && rawTotal !== undefined ? totalFromHeader : sum
      };
    }
  } catch {
    // Fall back to zeroed counts if header is absent or malformed
  }
  return { counts: emptyCounts, total_records: Number(rawTotal) || 0 };
}

export async function downloadCurrentFarmExport(
  format: 'json' | 'csv'
): Promise<FarmExportResult> {
  const res = await apiClient.get<Blob>('/farms/current/export', {
    params: { format },
    responseType: 'blob'
  });

  const headers = res.headers as Record<string, unknown>;
  const fallbackName = `farm-export-${format}.zip`;
  const filename = parseContentDispositionFilename(headers['content-disposition'], fallbackName);
  const { counts, total_records } = parseCountsHeader(
    headers['x-export-counts'],
    headers['x-export-total']
  );

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const url = window.URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }

  return { filename, total_records, counts };
}
