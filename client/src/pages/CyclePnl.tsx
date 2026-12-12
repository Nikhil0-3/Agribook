import React, { useState } from 'react';
import {
  ArrowLeft,
  Coins,
  FileDown,
  Printer,
  ReceiptIndianRupee,
  Scale,
  TrendingUp,
  Users,
  Wallet
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { pickLocalizedName } from '../lib/localizedNames';
import {
  buildPdfLabelsDict,
  fetchReportPrintHtml,
  useCyclePnlReport
} from '../api/reports';
import {
  ReportPreviewModal,
  type ReportPreviewTarget
} from '../components/domain/ReportPreviewModal';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionCard,
  StatCard,
  UpdatingBadge
} from '../components/ui';
import { LazyChart } from '../components/ui/LazyChart';
import { formatQuantity, getActiveLanguage } from '../lib/format';
import { formatINR } from '../lib/money';
import { openAndPrintAsyncHtml } from '../lib/printHtml';
import { useSeasonFilter } from '../lib/season';

const GROUP_PALETTE = [
  'var(--color-brand)',
  'var(--color-amber)',
  'var(--color-blue)',
  'var(--color-brand-500)',
  'var(--color-muted)',
  'var(--color-danger)'
] as const;

export default function CyclePnl() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();

  const {
    data: report,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt,
    refetch
  } = useCyclePnlReport(id);
  const [previewTarget, setPreviewTarget] = useState<ReportPreviewTarget | null>(null);

  if (isLoading || (!report && isFetching)) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 rounded bg-sand-200 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx} className="h-28 animate-pulse bg-sand-100" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !report) {
    return (
      <Card className="py-10 text-center space-y-3">
        <p className="text-sm text-red-600">{t('plots.loadError')}</p>
        <div className="flex justify-center gap-2">
          <Button variant="secondary" onClick={() => navigate(withSeason('/reports'))}>
            {t('reportsPage.backToReports')}
          </Button>
          <Button variant="primary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      </Card>
    );
  }

  const activeLang = getActiveLanguage(i18n.language);
  const isPrintLang = activeLang === 'mr' || activeLang === 'hi';
  const cropDisplay = pickLocalizedName(
    report.cycle.crop_names,
    i18n.language,
    report.cycle.crop_name
  );

  const profitTone =
    report.gross_profit_paise > 0
      ? ('success' as const)
      : report.gross_profit_paise < 0
        ? ('danger' as const)
        : ('neutral' as const);

  const openPdfModal = () => {
    setPreviewTarget({
      type: 'cycle',
      entityId: report.cycle.id,
      pdfPath: `/reports/cycle/${report.cycle.id}.pdf`,
      filename: `cycle-pnl-${report.cycle.crop_name.toLowerCase().replace(/\s+/g, '-')}.pdf`,
      title: `${t('cyclePnl.title')} — ${cropDisplay}`,
      shareHeadline: `${cropDisplay} ${t('cyclePnl.title')}`
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2 flex-wrap">
          <UpdatingBadge
            isFetching={isFetching}
            isPaused={isPaused}
            isFetchedAfterMount={isFetchedAfterMount}
            isError={isError}
            dataUpdatedAt={dataUpdatedAt}
          />
          <Link
            to={withSeason(`/cycles/${report.cycle.id}`)}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-brand-700"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{t('statement.backToCycle')}</span>
          </Link>
        </div>
      </div>

      <PageHeader
        title={`${cropDisplay} — ${t('cyclePnl.title')}`}
        subtitle={[
          report.farm?.name,
          report.cycle.plot_name,
          report.cycle.season_label,
          report.cycle.status === 'settled' ? t('reportsPdf.settledBadge') : report.cycle.status
        ]
          .filter(Boolean)
          .join(' • ')}
        breadcrumbs={[
          { label: t('reportsPage.title'), to: withSeason('/reports') },
          { label: cropDisplay, to: withSeason(`/cycles/${report.cycle.id}`) },
          { label: t('cyclePnl.title') }
        ]}
        action={
          <div className="flex items-center gap-2 flex-wrap print:hidden">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                if (isPrintLang) {
                  void openAndPrintAsyncHtml(
                    () =>
                      fetchReportPrintHtml(`/reports/cycle/${report.cycle.id}/print`, {
                        lang: activeLang,
                        labels: buildPdfLabelsDict(t)
                      }),
                    { loadingMessage: t('reportsPage.generatingPreview') }
                  ).catch(() => window.print());
                  return;
                }
                window.print();
              }}
            >
              {t('statement.printBtn')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
              onClick={openPdfModal}
            >
              {t('reportsPage.previewPdfBtn')}
            </Button>
          </div>
        }
      />

      {!report.has_expenses && !report.has_sales ? (
        <Card>
          <EmptyState
            icon={<Coins className="w-6 h-6" aria-hidden="true" />}
            title={t('cyclePnl.emptyTitle')}
            hint={t('cyclePnl.emptyHint')}
            action={
              <Link to={withSeason(`/cycles/${report.cycle.id}`)}>
                <Button variant="primary">{t('statement.backToCycle')}</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label={t('cyclePnl.kpiRevenue')}
              value={formatINR(report.net_revenue_paise)}
              delta={
                report.deductions_total_paise > 0
                  ? `${t('reportsPdf.deductionsLabel')}: ${formatINR(report.deductions_total_paise)}`
                  : undefined
              }
              icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
              tone="success"
            />
            <StatCard
              label={t('cyclePnl.kpiCost')}
              value={formatINR(report.total_cost_paise)}
              icon={<ReceiptIndianRupee className="w-5 h-5" aria-hidden="true" />}
              tone="warning"
            />
            <StatCard
              label={t('cyclePnl.kpiProfit')}
              value={formatINR(report.gross_profit_paise)}
              icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
              tone={profitTone}
            />
            <StatCard
              label={t('cyclePnl.kpiCostPerKg')}
              value={
                report.cost_per_kg_paise !== null
                  ? formatINR(report.cost_per_kg_paise)
                  : '-'
              }
              delta={
                report.total_harvest_kg > 0
                  ? formatQuantity(report.total_harvest_kg)
                  : t('cyclePnl.noHarvestYet')
              }
              icon={<Scale className="w-5 h-5" aria-hidden="true" />}
              tone="info"
            />
          </div>

          {!report.has_expenses ? (
            <Card>
              <EmptyState
                icon={<ReceiptIndianRupee className="w-6 h-6" aria-hidden="true" />}
                title={t('reportsPdf.noExpensesTitle')}
                hint={t('reportsPdf.noExpensesHint')}
                action={
                  <Link to={withSeason(`/cycles/${report.cycle.id}`)}>
                    <Button variant="secondary">{t('statement.backToCycle')}</Button>
                  </Link>
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <SectionCard title={t('cyclePnl.groupDonutTitle')}>
                <div className="flex flex-col gap-5">
                  <div className="w-full max-w-[260px] mx-auto">
                    <LazyChart heightClass="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={report.expenses_by_group}
                            dataKey="total_paise"
                            nameKey="group"
                            innerRadius={52}
                            outerRadius={82}
                            paddingAngle={2}
                          >
                            {report.expenses_by_group.map((entry, idx) => (
                              <Cell
                                key={entry.group}
                                fill={GROUP_PALETTE[idx % GROUP_PALETTE.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip formatter={(val: unknown) => formatINR(Number(val) || 0)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </LazyChart>
                  </div>

                  <div className="space-y-2.5 w-full">
                    {report.expenses_by_group.map((g, idx) => (
                      <div
                        key={g.group}
                        className="flex items-start justify-between gap-3 text-sm"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 mt-1"
                            style={{ backgroundColor: GROUP_PALETTE[idx % GROUP_PALETTE.length] }}
                          />
                          <span className="capitalize text-ink-700 leading-snug break-words">{g.group}</span>
                        </div>
                        <span className="font-semibold tabular-nums text-ink-900 shrink-0">
                          {formatINR(g.total_paise)} ({g.share_pct.toFixed(1)}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </SectionCard>

              <SectionCard title={t('cyclePnl.categoryTableTitle')}>
                <div className="overflow-x-auto border border-sand-200 rounded-card">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                        <th className="py-2.5 px-3">{t('reportsPdf.colCategory')}</th>
                        <th className="py-2.5 px-3 text-right">{t('reportsPdf.colSharePct')}</th>
                        <th className="py-2.5 px-3 text-right">{t('reportsPdf.colAmount')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand-200">
                      {report.expenses_by_category.map((row) => (
                        <tr key={row.category_id}>
                          <td className="py-2.5 px-3 text-ink-900">
                            {pickLocalizedName(row.names, i18n.language, row.category_name)}
                            <span className="ml-2 text-caption text-ink-500 capitalize">
                              ({row.group})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                            {row.share_pct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-ink-900">
                            {formatINR(row.total_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-sand-50 border-t border-sand-200 font-semibold text-ink-900">
                        <td className="py-2.5 px-3">{t('reportsPdf.totalLabel')}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">100.0%</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {formatINR(report.total_cost_paise)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </SectionCard>
            </div>
          )}

          {report.partner_split ? (
            <SectionCard
              title={t('reportsPdf.partnerSplitTitle')}
              action={
                <Badge tone="info">
                  <Users className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
                  {report.partner_split.partner_name} ({report.partner_split.revenue_share_pct}%)
                </Badge>
              }
            >
              <div className="sm:hidden space-y-2.5">
                {[
                  {
                    label: `${t('reportsPdf.farmerShareLabel')} (${report.partner_split.farmer_revenue_share_pct}%)`,
                    rev: report.partner_split.farmer_revenue_paise,
                    exp: report.partner_split.farmer_expense_paise,
                    net: report.partner_split.farmer_net_paise
                  },
                  {
                    label: `${report.partner_split.partner_name} (${report.partner_split.revenue_share_pct}%)`,
                    rev: report.partner_split.partner_revenue_paise,
                    exp: report.partner_split.partner_expense_paise,
                    net: report.partner_split.partner_net_paise
                  }
                ].map((party) => (
                  <Card key={party.label} padding="md" className="space-y-2 text-sm">
                    <div className="font-semibold text-ink-900 pb-1.5 border-b border-sand-200">
                      {party.label}
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500">{t('reportsPdf.revenueShareLabel')}</span>
                      <span className="tabular-nums text-ink-900">{formatINR(party.rev)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500">{t('reportsPdf.expenseShareLabel')}</span>
                      <span className="tabular-nums text-ink-700">{formatINR(party.exp)}</span>
                    </div>
                    <div className="flex justify-between gap-2 font-bold">
                      <span className="text-ink-700">{t('reportsPdf.netResultLabel')}</span>
                      <span className="tabular-nums text-ink-900">{formatINR(party.net)}</span>
                    </div>
                  </Card>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto border border-sand-200 rounded-card">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                      <th className="py-2.5 px-3">{t('reportsPdf.partnerLabel')}</th>
                      <th className="py-2.5 px-3 text-right">{t('reportsPdf.revenueShareLabel')}</th>
                      <th className="py-2.5 px-3 text-right">{t('reportsPdf.expenseShareLabel')}</th>
                      <th className="py-2.5 px-3 text-right">{t('reportsPdf.netResultLabel')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand-200">
                    <tr>
                      <td className="py-2.5 px-3 font-medium text-ink-900">
                        {t('reportsPdf.farmerShareLabel')} ({report.partner_split.farmer_revenue_share_pct}%)
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-ink-900">
                        {formatINR(report.partner_split.farmer_revenue_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                        {formatINR(report.partner_split.farmer_expense_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-ink-900">
                        {formatINR(report.partner_split.farmer_net_paise)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-medium text-ink-900">
                        {report.partner_split.partner_name} ({report.partner_split.revenue_share_pct}%)
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-ink-900">
                        {formatINR(report.partner_split.partner_revenue_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                        {formatINR(report.partner_split.partner_expense_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-ink-900">
                        {formatINR(report.partner_split.partner_net_paise)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </SectionCard>
          ) : null}
        </>
      )}

      <ReportPreviewModal
        open={Boolean(previewTarget)}
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
