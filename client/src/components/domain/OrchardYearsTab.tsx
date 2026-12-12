import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Coins, FileDown, Printer, Sprout, TrendingUp } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { useOrchardSummary } from '../../api/plotsAndCycles';
import {
  buildPdfLabelsDict,
  fetchReportPdfBlob,
  fetchReportPrintHtml
} from '../../api/reports';
import { formatNumber, formatQuantity, getActiveLanguage } from '../../lib/format';
import { formatINR } from '../../lib/money';
import { openAndPrintAsyncHtml } from '../../lib/printHtml';
import { Button, Card, EmptyState, SectionCard, StatCard, notify } from '../ui';
import { LazyChart } from '../ui/LazyChart';

export interface OrchardYearsTabProps {
  cycleId: string;
  selectedYear: number | null;
  onSelectYear: (year: number | null) => void;
}

export function OrchardYearsTab({ cycleId, selectedYear, onSelectYear }: OrchardYearsTabProps) {
  const { t, i18n } = useTranslation();
  const { data: summary, isLoading, isError, refetch } = useOrchardSummary(cycleId);
  const [downloadingLang, setDownloadingLang] = useState<'en' | 'mr' | 'hi' | null>(null);
  const activePrintLang: 'mr' | 'hi' = getActiveLanguage(i18n.language) === 'hi' ? 'hi' : 'mr';

  const chartData = useMemo(() => {
    if (!summary) return [];
    const cumByYear = new Map(summary.cumulative.map((c) => [c.crop_year, c.cumulative_net_paise]));
    return summary.years.map((yr) => ({
      year: String(yr.crop_year),
      costRs: Math.round(yr.total_expenses_paise / 100),
      revenueRs: Math.round(yr.total_revenue_paise / 100),
      cumulativeNetRs: Math.round((cumByYear.get(yr.crop_year) ?? 0) / 100)
    }));
  }, [summary]);

  const handleDownloadPdf = async (lang: 'en' | 'mr' | 'hi') => {
    setDownloadingLang(lang);
    try {
      if (lang === 'mr' || lang === 'hi') {
        await openAndPrintAsyncHtml(
          () =>
            fetchReportPrintHtml(`/reports/orchard/print?cycle_id=${cycleId}`, {
              lang,
              labels: buildPdfLabelsDict(t)
            }),
          { loadingMessage: t('reportsPage.generatingPreview') }
        );
        return;
      }

      const blob = await fetchReportPdfBlob(`/reports/orchard.pdf?cycle_id=${cycleId}`, {
        lang: 'en',
        download: true,
        labels: buildPdfLabelsDict(t)
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `orchard-${cycleId}-en.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    } finally {
      setDownloadingLang(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-card bg-sand-100 animate-pulse" />
        <div className="h-64 rounded-card bg-sand-100 animate-pulse" />
      </div>
    );
  }

  if (isError || !summary) {
    return (
      <SectionCard title={t('orchard.yearsTabTitle')}>
        <EmptyState
          icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
          title={t('plots.loadError')}
          hint={t('orchard.noYearsHint')}
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              {t('common.retry', 'Retry')}
            </Button>
          }
        />
      </SectionCard>
    );
  }

  const remainingPaise = Math.max(
    0,
    summary.lifetime.total_expenses_paise - summary.lifetime.total_revenue_paise
  );

  return (
    <div className="space-y-6">
      <Card
        className={
          summary.break_even_year !== null
            ? 'border-brand-600/30 bg-brand-50/70'
            : 'border-amber-500/30 bg-amber-50/70'
        }
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2
              className={`w-5 h-5 mt-0.5 shrink-0 ${
                summary.break_even_year !== null ? 'text-brand-700' : 'text-amber-700'
              }`}
              aria-hidden="true"
            />
            <div>
              <div className="text-sm font-semibold text-ink-900">
                {summary.break_even_year !== null
                  ? t('orchard.breakEvenReached', { year: summary.break_even_year })
                  : t('orchard.breakEvenNotReached', {
                      amount: formatINR(remainingPaise)
                    })}
              </div>
              <div className="text-caption text-ink-600 mt-0.5">
                {t('orchard.breakEvenSubtitle', {
                  count: summary.lifetime.year_count,
                  avgMaintenance: formatINR(summary.average_annual_maintenance_paise)
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
            <Button
              variant="secondary"
              size="sm"
              loading={downloadingLang === 'en'}
              leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleDownloadPdf('en')}
            >
              {t('orchard.downloadPdfEn')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={downloadingLang === activePrintLang}
              leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleDownloadPdf(activePrintLang)}
            >
              {t('orchard.downloadPdfMr')}
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label={t('orchard.establishmentCost')}
          value={formatINR(summary.establishment_paise)}
          icon={<Sprout className="w-5 h-5" aria-hidden="true" />}
          tone="info"
        />
        <StatCard
          label={t('orchard.maintenanceCost')}
          value={formatINR(summary.maintenance_paise)}
          icon={<Coins className="w-5 h-5" aria-hidden="true" />}
          tone="warning"
        />
        <StatCard
          label={t('orchard.avgAnnualMaintenance')}
          value={formatINR(summary.average_annual_maintenance_paise)}
          delta={t('orchard.excludesEstablishment')}
          icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
          tone="neutral"
        />
      </div>

      {summary.years.length === 0 ? (
        <SectionCard title={t('orchard.yearsTableTitle')}>
          <EmptyState
            icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
            title={t('orchard.noYearsTitle')}
            hint={t('orchard.noYearsHint')}
          />
        </SectionCard>
      ) : (
        <>
          <SectionCard
            title={t('orchard.yearsTableTitle')}
            action={
              selectedYear !== null ? (
                <Button variant="ghost" size="sm" onClick={() => onSelectYear(null)}>
                  {t('orchard.allYears')}
                </Button>
              ) : null
            }
          >
            <div className="sm:hidden space-y-2.5">
              {summary.years.map((yr) => {
                const isSelected = selectedYear === yr.crop_year;
                return (
                  <Card
                    key={yr.crop_year}
                    padding="md"
                    onClick={() => onSelectYear(isSelected ? null : yr.crop_year)}
                    className={`space-y-1.5 text-sm cursor-pointer ${isSelected ? 'border-brand-600 bg-brand-50/40' : ''}`}
                  >
                    <div className="flex items-center justify-between pb-1.5 border-b border-sand-200 font-semibold">
                      <span className="tabular-nums text-ink-900">{yr.crop_year}</span>
                      <span className={yr.net_paise >= 0 ? 'text-brand-700 tabular-nums' : 'text-red-600 tabular-nums'}>
                        {formatINR(yr.net_paise)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500">{t('orchard.colCost')}</span>
                      <span className="tabular-nums text-ink-900">{formatINR(yr.total_expenses_paise)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500">{t('orchard.colRevenue')}</span>
                      <span className="tabular-nums text-ink-900">{formatINR(yr.total_revenue_paise)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500">{t('orchard.colKg')}</span>
                      <span className="tabular-nums text-ink-700">{yr.harvest_kg > 0 ? formatQuantity(yr.harvest_kg) : '-'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500">{t('orchard.colCostPerKg')}</span>
                      <span className="tabular-nums text-ink-700">{yr.cost_per_kg_paise !== null ? formatINR(yr.cost_per_kg_paise) : '-'}</span>
                    </div>
                  </Card>
                );
              })}
            </div>

            <div className="hidden sm:block overflow-x-auto -mx-2 px-2">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border text-ink-600 text-xs uppercase tracking-wide">
                    <th className="py-2.5 px-2 text-left font-semibold">{t('orchard.colYear')}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{t('orchard.colCost')}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{t('orchard.colRevenue')}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{t('orchard.colProfit')}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{t('orchard.colKg')}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{t('orchard.colCostPerKg')}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.years.map((yr) => {
                    const isSelected = selectedYear === yr.crop_year;
                    return (
                      <tr
                        key={yr.crop_year}
                        onClick={() => onSelectYear(isSelected ? null : yr.crop_year)}
                        className={`border-b border-border/60 cursor-pointer transition-colors ${
                          isSelected ? 'bg-brand-50/70' : 'hover:bg-surface-50'
                        }`}
                      >
                        <td className="py-3 px-2 align-top font-semibold text-ink-900 tabular-nums">
                          {formatNumber(yr.crop_year, { useGrouping: false })}
                        </td>
                        <td className="py-3 px-2 text-right align-top">
                          <div className="font-semibold tabular-nums text-ink-900">
                            {formatINR(yr.total_expenses_paise)}
                          </div>
                          <div className="text-xs text-ink-500 tabular-nums mt-0.5">
                            {t('orchard.estMaintLine', {
                              est: formatINR(yr.establishment_paise),
                              maint: formatINR(yr.maintenance_paise)
                            })}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right align-top font-semibold tabular-nums text-ink-900">
                          {formatINR(yr.total_revenue_paise)}
                        </td>
                        <td
                          className={`py-3 px-2 text-right align-top font-semibold tabular-nums ${
                            yr.net_paise >= 0 ? 'text-brand-700' : 'text-red-600'
                          }`}
                        >
                          {formatINR(yr.net_paise)}
                        </td>
                        <td className="py-3 px-2 text-right align-top tabular-nums text-ink-700">
                          {yr.harvest_kg > 0 ? formatQuantity(yr.harvest_kg) : '-'}
                        </td>
                        <td className="py-3 px-2 text-right align-top tabular-nums text-ink-700">
                          {yr.cost_per_kg_paise !== null ? formatINR(yr.cost_per_kg_paise) : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-surface-100/90 border-t-2 border-border font-semibold text-ink-900">
                    <td className="py-3 px-2 align-top">
                      {t('orchard.lifetimeTotalRow', { count: summary.lifetime.year_count })}
                    </td>
                    <td className="py-3 px-2 text-right align-top">
                      <div className="tabular-nums">{formatINR(summary.lifetime.total_expenses_paise)}</div>
                      <div className="text-xs font-normal text-ink-600 tabular-nums mt-0.5">
                        {t('orchard.estMaintLine', {
                          est: formatINR(summary.establishment_paise),
                          maint: formatINR(summary.maintenance_paise)
                        })}
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right align-top tabular-nums">
                      {formatINR(summary.lifetime.total_revenue_paise)}
                    </td>
                    <td
                      className={`py-3 px-2 text-right align-top tabular-nums ${
                        summary.lifetime.net_paise >= 0 ? 'text-brand-700' : 'text-red-600'
                      }`}
                    >
                      {formatINR(summary.lifetime.net_paise)}
                    </td>
                    <td className="py-3 px-2 text-right align-top tabular-nums">
                      {summary.lifetime.harvest_kg > 0
                        ? formatQuantity(summary.lifetime.harvest_kg)
                        : '-'}
                    </td>
                    <td className="py-3 px-2 text-right align-top tabular-nums">
                      {summary.lifetime.cost_per_kg_paise !== null
                        ? formatINR(summary.lifetime.cost_per_kg_paise)
                        : '-'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SectionCard>

          <SectionCard title={t('orchard.chartTitle')}>
            <LazyChart heightClass="h-72">
              <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                    <ReferenceLine yAxisId="right" y={0} stroke="var(--color-muted)" strokeDasharray="4 4" />
                    <Tooltip
                      formatter={(val: unknown) => formatINR(Math.round((Number(val) || 0) * 100))}
                    />
                    <Legend />
                    <Bar
                      yAxisId="left"
                      dataKey="costRs"
                      name={t('orchard.chartCost')}
                      fill="var(--color-amber)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="revenueRs"
                      name={t('orchard.chartRevenue')}
                      fill="var(--color-brand)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumulativeNetRs"
                      name={t('orchard.chartCumulativeNet')}
                      stroke="var(--color-blue)"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                </ComposedChart>
              </ResponsiveContainer>
            </LazyChart>
          </SectionCard>
        </>
      )}
    </div>
  );
}
