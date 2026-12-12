import React, { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { useExpenses } from '../../api/expensesAndLedger';
import { usePriceCompare, useSales } from '../../api/salesAndReceivables';
import { formatDate } from '../../lib/format';
import { formatINR } from '../../lib/money';
import { Card, SectionCard, StatCard } from '../ui';
import { CycleSalesSection } from './CycleSalesSection';

export interface CycleSalesTabProps {
  cycleId: string;
  cropYear?: number | null;
  hasPartnership: boolean;
  isSettled: boolean;
}

export function CycleSalesTab({
  cycleId,
  cropYear = null,
  hasPartnership,
  isSettled
}: CycleSalesTabProps) {
  const { t } = useTranslation();
  const { data: sales } = useSales({
    cycle_id: cycleId,
    ...(cropYear !== null ? { crop_year: cropYear } : {})
  });
  const { data: expenses } = useExpenses({
    cycle_id: cycleId,
    ...(cropYear !== null ? { crop_year: cropYear } : {})
  });
  const { data: priceCompare } = usePriceCompare(cycleId);

  const gradeStats = useMemo(() => {
    const map = { A: 0, B: 0, other: 0 };
    let netRevenue = 0;
    for (const s of sales ?? []) {
      if (s.status === 'void') continue;
      map[s.grade] = (map[s.grade] ?? 0) + s.quantity;
      netRevenue += s.net_paise;
    }
    return { grades: map, netRevenue };
  }, [sales]);

  const cumulativeSeries = useMemo(() => {
    const events: Array<{ date: string; saleDelta: number; costDelta: number }> = [];
    for (const s of sales ?? []) {
      if (s.status === 'void') continue;
      events.push({ date: s.sale_date.slice(0, 10), saleDelta: s.net_paise, costDelta: 0 });
    }
    for (const e of expenses ?? []) {
      if (e.status === 'void') continue;
      events.push({ date: e.expense_date.slice(0, 10), saleDelta: 0, costDelta: e.amount_paise });
    }
    events.sort((a, b) => a.date.localeCompare(b.date));

    const byDate = new Map<string, { saleDelta: number; costDelta: number }>();
    for (const ev of events) {
      const prev = byDate.get(ev.date) ?? { saleDelta: 0, costDelta: 0 };
      prev.saleDelta += ev.saleDelta;
      prev.costDelta += ev.costDelta;
      byDate.set(ev.date, prev);
    }

    let cumSales = 0;
    let cumCost = 0;
    return Array.from(byDate.entries()).map(([date, deltas]) => {
      cumSales += deltas.saleDelta;
      cumCost += deltas.costDelta;
      return {
        date: formatDate(`${date}T00:00:00Z`, {
          day: '2-digit',
          month: 'short'
        }),
        salesRs: Math.round(cumSales / 100),
        costRs: Math.round(cumCost / 100)
      };
    });
  }, [sales, expenses]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label={t('salesPage.netSaleLabel')}
          value={formatINR(gradeStats.netRevenue)}
          icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
          tone="success"
        />
        <StatCard
          label={t('salesPage.avgRateLabel')}
          value={
            priceCompare
              ? formatINR(priceCompare.farm_realised_rate_per_quintal_paise)
              : formatINR(0)
          }
          delta={
            priceCompare?.mandi_modal_rate_per_quintal_paise
              ? `${t('salesPage.mandiCompareLabel')}: ${formatINR(
                  priceCompare.mandi_modal_rate_per_quintal_paise
                )}`
              : undefined
          }
          tone="info"
        />
        <Card className="space-y-1">
          <div className="text-caption text-ink-500">{t('salesPage.gradeSummaryTitle')}</div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-ink-700">Grade A</span>
            <strong className="tabular-nums text-ink-900">{gradeStats.grades.A}</strong>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-ink-700">Grade B</span>
            <strong className="tabular-nums text-ink-900">{gradeStats.grades.B}</strong>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-ink-700">Other</span>
            <strong className="tabular-nums text-ink-900">{gradeStats.grades.other}</strong>
          </div>
        </Card>
      </div>

      {cumulativeSeries.length > 0 ? (
        <SectionCard title={t('salesPage.breakEvenChartTitle')}>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={cumulativeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(val: unknown) => formatINR((Number(val) || 0) * 100)} />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="salesRs"
                  name={t('salesPage.netSaleLabel')}
                  stroke="var(--color-brand)"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="costRs"
                  name={t('cycleDetail.kpiExpense')}
                  stroke="var(--color-amber)"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>
      ) : null}

      <CycleSalesSection
        cycleId={cycleId}
        cropYear={cropYear}
        hasPartnership={hasPartnership}
        isSettled={isSettled}
      />
    </div>
  );
}
