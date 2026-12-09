import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Clock,
  FileDown,
  PieChart as PieChartIcon,
  Printer,
  Sprout,
  Users,
  Wallet
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCycles } from '../api/plotsAndCycles';
import { usePartnerMineOverview } from '../api/requests';
import {
  useCashflowReport,
  useCategorySpendReport,
  useLabourByEmployerReport,
  useReceivablesReport
} from '../api/reports';
import { useWorkers } from '../api/workersAndAttendance';
import {
  ReportPreviewModal,
  type ReportPreviewTarget
} from '../components/domain/ReportPreviewModal';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Button,
  Card,
  EmptyState,
  Input,
  SectionCard,
  Select
} from '../components/ui';
import { useCapability } from '../hooks/useCapability';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';
import { useAuthStore } from '../stores/authStore';

export default function Reports() {
  const { t, i18n } = useTranslation();
  const { withSeason } = useSeasonFilter();
  const user = useAuthStore((s) => s.user);
  const isPartner = user?.role === 'partner';
  const canCashflow = useCapability('report.read');
  const canPartnership = useCapability('partnership.read');

  const { data: cycles = [] } = useCycles();
  const { data: workers = [] } = useWorkers();
  const { data: partnerOverview } = usePartnerMineOverview(canPartnership);

  const partnerships = useMemo(
    () => partnerOverview?.partnerships ?? [],
    [partnerOverview]
  );

  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [selectedPartnershipId, setSelectedPartnershipId] = useState('');
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [labourCycleId, setLabourCycleId] = useState('');

  const [partnerFrom, setPartnerFrom] = useState('');
  const [partnerTo, setPartnerTo] = useState('');
  const [workerFrom, setWorkerFrom] = useState('');
  const [workerTo, setWorkerTo] = useState('');
  const [cashflowFrom, setCashflowFrom] = useState('');
  const [cashflowTo, setCashflowTo] = useState('');
  const [spendSeason, setSpendSeason] = useState('');

  const [activeInlinePanel, setActiveInlinePanel] = useState<
    'cashflow' | 'category' | 'labour' | 'receivables' | null
  >(null);
  const [previewTarget, setPreviewTarget] = useState<ReportPreviewTarget | null>(null);

  useEffect(() => {
    if (!selectedCycleId && cycles.length > 0) setSelectedCycleId(cycles[0].id);
    if (!labourCycleId && cycles.length > 0) setLabourCycleId(cycles[0].id);
  }, [cycles, selectedCycleId, labourCycleId]);

  useEffect(() => {
    if (!selectedPartnershipId && partnerships.length > 0) {
      setSelectedPartnershipId(partnerships[0].id);
    }
  }, [partnerships, selectedPartnershipId]);

  useEffect(() => {
    if (!selectedWorkerId && workers.length > 0) {
      setSelectedWorkerId(workers[0].id);
    }
  }, [workers, selectedWorkerId]);

  const { data: cashflowData, isFetching: cashflowLoading } = useCashflowReport(
    cashflowFrom || undefined,
    cashflowTo || undefined,
    activeInlinePanel === 'cashflow' && canCashflow
  );
  const { data: categorySpendData, isFetching: categoryLoading } = useCategorySpendReport(
    spendSeason || undefined,
    activeInlinePanel === 'category'
  );
  const { data: receivablesData, isFetching: receivablesLoading } = useReceivablesReport(
    activeInlinePanel === 'receivables'
  );
  const { data: labourData, isFetching: labourLoading } = useLabourByEmployerReport(
    activeInlinePanel === 'labour' ? labourCycleId : undefined
  );

  const isMr = i18n.language === 'mr';
  const cycleOptions = cycles.map((c) => ({
    value: c.id,
    label: c.plot_name ? `${c.crop_name} (${c.plot_name})` : c.crop_name
  }));

  const selectedCycleObj = cycles.find((c) => c.id === selectedCycleId);
  const selectedPartnershipObj = partnerships.find((p) => p.id === selectedPartnershipId);
  const selectedWorkerObj = workers.find((w) => w.id === selectedWorkerId);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('reportsPage.title')}
        subtitle={t('reportsPage.subtitle')}
        action={
          <Button
            variant="secondary"
            size="sm"
            className="print:hidden"
            leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
            onClick={() => window.print()}
          >
            {t('statement.printBtn')}
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 print:hidden">
        {/* 1. Cycle P&L */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <Sprout className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.cyclePnl.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.cyclePnl.question')}</p>
            <Select
              label={t('reportsPage.selectCycle')}
              value={selectedCycleId}
              onChange={(e) => setSelectedCycleId(e.target.value)}
              options={cycleOptions}
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            {selectedCycleId ? (
              <Link to={withSeason(`/reports/cycles/${selectedCycleId}`)} className="flex-1">
                <Button variant="primary" size="sm" className="w-full">
                  {t('reportsPage.openAnalysisBtn')}
                </Button>
              </Link>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              disabled={!selectedCycleId}
              leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
              onClick={() =>
                selectedCycleId &&
                setPreviewTarget({
                  type: 'cycle',
                  entityId: selectedCycleId,
                  pdfPath: `/reports/cycle/${selectedCycleId}.pdf`,
                  filename: `cycle-pnl-${selectedCycleId}.pdf`,
                  title: `${t('cyclePnl.title')} — ${selectedCycleObj?.crop_name ?? ''}`,
                  shareHeadline: `${selectedCycleObj?.crop_name ?? ''} ${t('cyclePnl.title')}`
                })
              }
            >
              PDF
            </Button>
          </div>
        </Card>

        {/* 2. Partner Statement */}
        {canPartnership ? (
          <Card className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-brand-700 font-semibold">
                <BookOpen className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2>{t('reportsPage.cards.partner.title')}</h2>
              </div>
              <p className="text-sm text-ink-500">{t('reportsPage.cards.partner.question')}</p>
              <Select
                label={t('reportsPage.selectPartnership')}
                value={selectedPartnershipId}
                onChange={(e) => setSelectedPartnershipId(e.target.value)}
                options={partnerships.map((p) => ({
                  value: p.id,
                  label: `${p.partner_name} — ${p.crop_name}`
                }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="date"
                  label={t('reportsPage.fromLabel')}
                  value={partnerFrom}
                  onChange={(e) => setPartnerFrom(e.target.value)}
                />
                <Input
                  type="date"
                  label={t('reportsPage.toLabel')}
                  value={partnerTo}
                  onChange={(e) => setPartnerTo(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              {selectedPartnershipId ? (
                <Link to={withSeason(`/statements/partner/${selectedPartnershipId}`)} className="flex-1">
                  <Button variant="secondary" size="sm" className="w-full">
                    {t('reportsPage.viewScreenBtn')}
                  </Button>
                </Link>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                disabled={!selectedPartnershipId}
                leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  selectedPartnershipId &&
                  setPreviewTarget({
                    type: 'partner',
                    entityId: selectedPartnershipId,
                    pdfPath: `/reports/partner/${selectedPartnershipId}.pdf`,
                    filename: `partner-statement-${selectedPartnershipId}.pdf`,
                    title: `${t('reportsPdf.partnerStatementTitle')} — ${selectedPartnershipObj?.partner_name ?? ''}`,
                    shareHeadline: `${t('reportsPdf.partnerStatementTitle')} (${selectedPartnershipObj?.partner_name ?? ''})`,
                    from: partnerFrom || undefined,
                    to: partnerTo || undefined
                  })
                }
              >
                {t('reportsPage.previewPdfBtn')}
              </Button>
            </div>
          </Card>
        ) : null}

        {/* 3. Worker Statement */}
        {!isPartner ? (
          <Card className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-brand-700 font-semibold">
                <Users className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2>{t('reportsPage.cards.worker.title')}</h2>
              </div>
              <p className="text-sm text-ink-500">{t('reportsPage.cards.worker.question')}</p>
              <Select
                label={t('reportsPage.selectWorker')}
                value={selectedWorkerId}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                options={workers.map((w) => ({
                  value: w.id,
                  label: w.name
                }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="date"
                  label={t('reportsPage.fromLabel')}
                  value={workerFrom}
                  onChange={(e) => setWorkerFrom(e.target.value)}
                />
                <Input
                  type="date"
                  label={t('reportsPage.toLabel')}
                  value={workerTo}
                  onChange={(e) => setWorkerTo(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              {selectedWorkerId ? (
                <Link to={withSeason(`/workers/${selectedWorkerId}/statement`)} className="flex-1">
                  <Button variant="secondary" size="sm" className="w-full">
                    {t('reportsPage.viewScreenBtn')}
                  </Button>
                </Link>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                disabled={!selectedWorkerId}
                leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  selectedWorkerId &&
                  setPreviewTarget({
                    type: 'worker',
                    entityId: selectedWorkerId,
                    pdfPath: `/reports/worker/${selectedWorkerId}.pdf`,
                    filename: `worker-statement-${selectedWorkerId}.pdf`,
                    title: `${t('reportsPdf.workerStatementTitle')} — ${selectedWorkerObj?.name ?? ''}`,
                    shareHeadline: `${t('reportsPdf.workerStatementTitle')} (${selectedWorkerObj?.name ?? ''})`,
                    from: workerFrom || undefined,
                    to: workerTo || undefined
                  })
                }
              >
                {t('reportsPage.previewPdfBtn')}
              </Button>
            </div>
          </Card>
        ) : null}

        {/* 4. Receivables Ageing */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <Clock className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.receivables.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.receivables.question')}</p>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => setActiveInlinePanel('receivables')}
            >
              {t('reportsPage.generateBtn')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
              onClick={() =>
                setPreviewTarget({
                  type: 'receivables',
                  pdfPath: '/reports/receivables.pdf',
                  filename: 'receivables-ageing.pdf',
                  title: t('reportsPdf.receivablesTitle'),
                  shareHeadline: t('reportsPdf.receivablesTitle')
                })
              }
            >
              PDF
            </Button>
          </div>
        </Card>

        {/* 5. Weekly Cashflow */}
        {canCashflow ? (
          <Card className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-brand-700 font-semibold">
                <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2>{t('reportsPage.cards.cashflow.title')}</h2>
              </div>
              <p className="text-sm text-ink-500">{t('reportsPage.cards.cashflow.question')}</p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="date"
                  label={t('reportsPage.fromLabel')}
                  value={cashflowFrom}
                  onChange={(e) => setCashflowFrom(e.target.value)}
                />
                <Input
                  type="date"
                  label={t('reportsPage.toLabel')}
                  value={cashflowTo}
                  onChange={(e) => setCashflowTo(e.target.value)}
                />
              </div>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setActiveInlinePanel('cashflow')}
            >
              {t('reportsPage.generateBtn')}
            </Button>
          </Card>
        ) : null}

        {/* 6. Category Spend */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <PieChartIcon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.categorySpend.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.categorySpend.question')}</p>
            <Select
              label={t('reportsPdf.seasonLabel')}
              value={spendSeason}
              onChange={(e) => setSpendSeason(e.target.value)}
              options={[
                { value: '', label: t('reportsPage.allSeasons') },
                { value: 'kharif2026', label: t('nav.seasons.kharif2026') },
                { value: 'rabi2026', label: t('nav.seasons.rabi2026') },
                { value: 'annual', label: t('nav.seasons.annual') }
              ]}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setActiveInlinePanel('category')}
          >
            {t('reportsPage.generateBtn')}
          </Button>
        </Card>

        {/* 7. Labour by Employer */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <BarChart3 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.labourEmployer.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.labourEmployer.question')}</p>
            <Select
              label={t('reportsPage.selectCycle')}
              value={labourCycleId}
              onChange={(e) => setLabourCycleId(e.target.value)}
              options={cycleOptions}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={!labourCycleId}
            onClick={() => setActiveInlinePanel('labour')}
          >
            {t('reportsPage.generateBtn')}
          </Button>
        </Card>
      </div>

      {/* Inline Preview Section for Table/Summary Reports */}
      {activeInlinePanel === 'cashflow' ? (
        <SectionCard title={t('reportsPage.cards.cashflow.title')}>
          {cashflowLoading ? (
            <div className="h-32 animate-pulse bg-sand-100 rounded-card" />
          ) : !cashflowData || cashflowData.weeks.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-6 h-6" aria-hidden="true" />}
              title={t('reportsPage.emptyReportTitle')}
              hint={t('reportsPage.emptyCashflowHint')}
            />
          ) : (
            <>
            <div className="sm:hidden space-y-2.5">
              {cashflowData.weeks.map((wk) => (
                <Card key={wk.week_start} padding="md" className="space-y-1.5 text-sm">
                  <div className="font-semibold text-ink-900 tabular-nums pb-1.5 border-b border-sand-200">
                    {wk.week_start} – {wk.week_end}
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500">{t('reportsPage.inflowCol')}</span>
                    <span className="tabular-nums text-brand-700">{formatINR(wk.inflow_paise)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500">{t('reportsPage.outflowCol')}</span>
                    <span className="tabular-nums text-red-600">{formatINR(wk.outflow_paise)}</span>
                  </div>
                  <div className="flex justify-between gap-2 font-semibold">
                    <span className="text-ink-700">{t('reportsPage.runningPosCol')}</span>
                    <span className="tabular-nums text-ink-900">{formatINR(wk.running_position_paise)}</span>
                  </div>
                </Card>
              ))}
            </div>
            <div className="hidden sm:block overflow-x-auto border border-sand-200 rounded-card">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                    <th className="py-2.5 px-3">{t('reportsPage.weekCol')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPage.inflowCol')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPage.outflowCol')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPage.runningPosCol')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-200">
                  {cashflowData.weeks.map((wk) => (
                    <tr key={wk.week_start}>
                      <td className="py-2.5 px-3 tabular-nums">
                        {wk.week_start} – {wk.week_end}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-brand-700">
                        {formatINR(wk.inflow_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-red-600">
                        {formatINR(wk.outflow_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-ink-900">
                        {formatINR(wk.running_position_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </SectionCard>
      ) : activeInlinePanel === 'receivables' ? (
        <SectionCard title={t('reportsPdf.receivablesTitle')}>
          {receivablesLoading ? (
            <div className="h-32 animate-pulse bg-sand-100 rounded-card" />
          ) : !receivablesData || receivablesData.buyers.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-6 h-6" aria-hidden="true" />}
              title={t('reportsPdf.noReceivablesMessage')}
              hint=""
            />
          ) : (
            <>
            <div className="sm:hidden space-y-2.5">
              {receivablesData.buyers.map((b) => (
                <Card key={b.buyer_name} padding="md" className="space-y-1.5 text-sm">
                  <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-sand-200 font-semibold">
                    <span className="text-ink-900 break-words">{b.buyer_name}</span>
                    <span className="tabular-nums text-ink-900 shrink-0">{formatINR(b.outstanding_paise)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <div className="flex justify-between"><span className="text-ink-500">{t('reportsPdf.col0_15')}</span><span className="tabular-nums">{formatINR(b.bucket_0_15_paise)}</span></div>
                    <div className="flex justify-between"><span className="text-ink-500">{t('reportsPdf.col16_30')}</span><span className="tabular-nums">{formatINR(b.bucket_16_30_paise)}</span></div>
                    <div className="flex justify-between"><span className="text-ink-500">{t('reportsPdf.col31_60')}</span><span className="tabular-nums">{formatINR(b.bucket_31_60_paise)}</span></div>
                    <div className="flex justify-between"><span className="text-ink-500">{t('reportsPdf.col60Plus')}</span><span className="tabular-nums">{formatINR(b.bucket_60_plus_paise)}</span></div>
                  </div>
                </Card>
              ))}
            </div>
            <div className="hidden sm:block overflow-x-auto border border-sand-200 rounded-card">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                    <th className="py-2.5 px-3">{t('reportsPdf.colBuyer')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.col0_15')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.col16_30')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.col31_60')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.col60Plus')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.colAmount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-200">
                  {receivablesData.buyers.map((b) => (
                    <tr key={b.buyer_name}>
                      <td className="py-2.5 px-3 font-medium text-ink-900">{b.buyer_name}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatINR(b.bucket_0_15_paise)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatINR(b.bucket_16_30_paise)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatINR(b.bucket_31_60_paise)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatINR(b.bucket_60_plus_paise)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">{formatINR(b.outstanding_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </SectionCard>
      ) : activeInlinePanel === 'category' ? (
        <SectionCard title={t('reportsPage.cards.categorySpend.title')}>
          {categoryLoading ? (
            <div className="h-32 animate-pulse bg-sand-100 rounded-card" />
          ) : !categorySpendData || categorySpendData.categories.length === 0 ? (
            <EmptyState
              icon={<PieChartIcon className="w-6 h-6" aria-hidden="true" />}
              title={t('reportsPdf.noExpensesTitle')}
              hint={t('reportsPdf.noExpensesHint')}
            />
          ) : (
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
                  {categorySpendData.categories.map((c) => (
                    <tr key={c.category_id}>
                      <td className="py-2.5 px-3">
                        {isMr && c.local_name ? c.local_name : c.category_name}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{c.share_pct.toFixed(1)}%</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatINR(c.total_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : activeInlinePanel === 'labour' ? (
        <SectionCard title={t('reportsPage.cards.labourEmployer.title')}>
          {labourLoading ? (
            <div className="h-32 animate-pulse bg-sand-100 rounded-card" />
          ) : !labourData || labourData.employers.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="w-6 h-6" aria-hidden="true" />}
              title={t('reportsPage.emptyReportTitle')}
              hint={t('reportsPage.emptyLabourHint')}
            />
          ) : (
            <div className="overflow-x-auto border border-sand-200 rounded-card">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                    <th className="py-2.5 px-3">{t('reportsPdf.colEmployer')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.daysWorkedLabel')}</th>
                    <th className="py-2.5 px-3 text-right">{t('reportsPdf.colAmount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-200">
                  {labourData.employers.map((emp, idx) => (
                    <tr key={`${emp.employer_type}-${emp.employer_user_id ?? idx}`}>
                      <td className="py-2.5 px-3 font-medium">
                        {emp.employer_name} ({emp.employer_type})
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{emp.days}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatINR(emp.wages_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : null}

      <ReportPreviewModal
        open={Boolean(previewTarget)}
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
