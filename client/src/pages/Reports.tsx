import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Clock,
  FileDown,
  Files,
  GitCompareArrows,
  Landmark,
  PieChart as PieChartIcon,
  Printer,
  ShieldAlert,
  Sprout,
  Users,
  Wallet
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatNumber, getActiveLanguage, toLocaleDigits } from '../lib/format';
import { pickLocalizedName } from '../lib/localizedNames';
import { useCycles } from '../api/plotsAndCycles';
import { usePartnerMineOverview } from '../api/requests';
import {
  useCashflowReport,
  useCategorySpendReport,
  useLabourByEmployerReport,
  useReceivablesReport,
  useSeasonComparisonReport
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
  const [bankCycleId, setBankCycleId] = useState('');
  const [bankCropYear, setBankCropYear] = useState(() => String(new Date().getFullYear()));
  const [insCycleId, setInsCycleId] = useState('');
  const [insDamageDate, setInsDamageDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [insDamageDesc, setInsDamageDesc] = useState('');
  const [insExpectedRs, setInsExpectedRs] = useState('');
  const [cmpPlotId, setCmpPlotId] = useState('');
  const [cmpCropName, setCmpCropName] = useState('');
  const [cmpYearA, setCmpYearA] = useState('');
  const [cmpYearB, setCmpYearB] = useState('');

  const [activeInlinePanel, setActiveInlinePanel] = useState<
    'cashflow' | 'category' | 'labour' | 'receivables' | 'comparison' | null
  >(null);
  const [previewTarget, setPreviewTarget] = useState<ReportPreviewTarget | null>(null);

  useEffect(() => {
    if (!selectedCycleId && cycles.length > 0) setSelectedCycleId(cycles[0].id);
    if (!labourCycleId && cycles.length > 0) setLabourCycleId(cycles[0].id);
    if (!insCycleId && cycles.length > 0) setInsCycleId(cycles[0].id);
  }, [cycles, selectedCycleId, labourCycleId, insCycleId]);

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
  const { data: comparisonData, isFetching: comparisonLoading } = useSeasonComparisonReport(
    {
      plot_id: cmpPlotId || undefined,
      crop_name: cmpCropName || undefined,
      year_a: cmpYearA ? Number(cmpYearA) : undefined,
      year_b: cmpYearB ? Number(cmpYearB) : undefined
    },
    activeInlinePanel === 'comparison'
  );

  const activeLang = getActiveLanguage(i18n.language);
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

        {/* 8. Bank-Ready Income Statement */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <Landmark className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.bankIncome.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.bankIncome.question')}</p>
            <Select
              label={t('reportsPage.selectCycle')}
              value={bankCycleId}
              onChange={(e) => setBankCycleId(e.target.value)}
              options={[{ value: '', label: t('reportsPage.allCycles') }, ...cycleOptions]}
            />
            <Input
              type="number"
              min="2000"
              max="2100"
              label={t('reportsPage.cards.bankIncome.yearLabel')}
              value={bankCropYear}
              onChange={(e) => setBankCropYear(e.target.value)}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
            onClick={() =>
              setPreviewTarget({
                type: 'bank-income',
                entityId: bankCycleId || undefined,
                pdfPath: bankCycleId
                  ? `/reports/bank-income/${bankCycleId}/pdf`
                  : '/reports/bank-income.pdf',
                filename: bankCycleId
                  ? `bank-income-${bankCycleId}-${bankCropYear || 'statement'}.pdf`
                  : `bank-income-${bankCropYear || 'statement'}.pdf`,
                title: `${t('reportsPage.cards.bankIncome.title')} (${bankCropYear})`,
                shareHeadline: t('reportsPage.cards.bankIncome.title'),
                supportsLocalizedPdf: Boolean(bankCycleId),
                extraParams: { crop_year: bankCropYear || undefined }
              })
            }
          >
            {t('reportsPage.previewPdfBtn')}
          </Button>
        </Card>

        {/* 9. Insurance Claim Report */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.insuranceClaim.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.insuranceClaim.question')}</p>
            <Select
              label={t('reportsPage.selectCycle')}
              value={insCycleId}
              onChange={(e) => setInsCycleId(e.target.value)}
              options={cycleOptions}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="date"
                label={t('reportsPage.cards.insuranceClaim.damageDateLabel')}
                value={insDamageDate}
                onChange={(e) => setInsDamageDate(e.target.value)}
              />
              <Input
                type="number"
                min="0"
                label={t('reportsPage.cards.insuranceClaim.expectedRevLabel')}
                value={insExpectedRs}
                onChange={(e) => setInsExpectedRs(e.target.value)}
              />
            </div>
            <Input
              label={t('reportsPage.cards.insuranceClaim.damageDescLabel')}
              placeholder={t('reportsPage.cards.insuranceClaim.damageDescPlaceholder')}
              value={insDamageDesc}
              onChange={(e) => setInsDamageDesc(e.target.value)}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={!insCycleId}
            leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
            onClick={() =>
              insCycleId &&
              setPreviewTarget({
                type: 'insurance-claim',
                entityId: insCycleId,
                pdfPath: `/reports/insurance-claim/${insCycleId}/pdf`,
                filename: `insurance-claim-${insCycleId}.pdf`,
                title: t('reportsPage.cards.insuranceClaim.title'),
                shareHeadline: t('reportsPage.cards.insuranceClaim.title'),
                supportsLocalizedPdf: true,
                extraParams: {
                  damage_date: insDamageDate || undefined,
                  damage_description: insDamageDesc.trim() || undefined,
                  expected_revenue_paise:
                    insExpectedRs && Number(insExpectedRs) >= 0
                      ? String(Math.round(Number(insExpectedRs) * 100))
                      : undefined
                }
              })
            }
          >
            {t('reportsPage.previewPdfBtn')}
          </Button>
        </Card>

        {/* 10. Season Comparison */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <GitCompareArrows className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.seasonComparison.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">
              {t('reportsPage.cards.seasonComparison.question')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                label={t('reportsPage.cards.seasonComparison.yearALabel')}
                placeholder="2025"
                value={cmpYearA}
                onChange={(e) => setCmpYearA(e.target.value)}
              />
              <Input
                type="number"
                label={t('reportsPage.cards.seasonComparison.yearBLabel')}
                placeholder="2026"
                value={cmpYearB}
                onChange={(e) => setCmpYearB(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select
                label={t('reportsPage.cards.seasonComparison.plotLabel')}
                value={cmpPlotId}
                onChange={(e) => setCmpPlotId(e.target.value)}
                options={[
                  { value: '', label: t('reportsPage.allSeasons') },
                  ...(comparisonData?.available_plots ?? []).map((p) => ({
                    value: p.id,
                    label: p.name
                  }))
                ]}
              />
              <Input
                label={t('reportsPage.cards.seasonComparison.cropLabel')}
                value={cmpCropName}
                onChange={(e) => setCmpCropName(e.target.value)}
                placeholder="Tomato..."
              />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => setActiveInlinePanel('comparison')}
            >
              {t('reportsPage.generateBtn')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
              onClick={() =>
                setPreviewTarget({
                  type: 'season-comparison',
                  pdfPath: '/reports/season-comparison.pdf',
                  filename: 'season-comparison.pdf',
                  title: t('reportsPage.cards.seasonComparison.title'),
                  shareHeadline: t('reportsPage.cards.seasonComparison.title'),
                  extraParams: {
                    plot_id: cmpPlotId || undefined,
                    crop_name: cmpCropName || undefined,
                    year_a: cmpYearA || undefined,
                    year_b: cmpYearB || undefined
                  }
                })
              }
            >
              PDF
            </Button>
          </div>
        </Card>

        {/* 11. Bulk All-Cycles PDF Dossier */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 font-semibold">
              <Files className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2>{t('reportsPage.cards.bulkCycles.title')}</h2>
            </div>
            <p className="text-sm text-ink-500">{t('reportsPage.cards.bulkCycles.question')}</p>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
            onClick={() =>
              setPreviewTarget({
                type: 'bulk-cycles',
                pdfPath: '/reports/bulk-cycles.pdf',
                filename: 'all-crop-cycles-dossier.pdf',
                title: t('reportsPage.cards.bulkCycles.title'),
                shareHeadline: t('reportsPage.cards.bulkCycles.title')
              })
            }
          >
            {t('reportsPage.cards.bulkCycles.downloadAllBtn')}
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
                        {pickLocalizedName(c.names, i18n.language, c.category_name)}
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
      ) : activeInlinePanel === 'comparison' ? (
        <SectionCard title={t('reportsPage.cards.seasonComparison.title')}>
          {comparisonLoading ? (
            <div className="h-32 animate-pulse bg-sand-100 rounded-card" />
          ) : !comparisonData ? (
            <EmptyState
              icon={<GitCompareArrows className="w-6 h-6" aria-hidden="true" />}
              title={t('reportsPage.emptyReportTitle')}
              hint=""
            />
          ) : (
            <div className="space-y-4">
              <div className="rounded-card border border-brand-200 bg-brand-50/70 p-3.5 text-sm font-semibold text-brand-900">
                {toLocaleDigits(
                  activeLang === 'mr'
                    ? comparisonData.summary_sentence_mr
                    : activeLang === 'hi'
                      ? (comparisonData.summary_sentence_hi ?? comparisonData.summary_sentence)
                      : comparisonData.summary_sentence,
                  activeLang
                )}
              </div>
              <div className="overflow-x-auto border border-sand-200 rounded-card">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                      <th className="py-2.5 px-3">{t('reportsPage.cards.seasonComparison.metricCol')}</th>
                      <th className="py-2.5 px-3 text-right">
                        {t('reportsPage.cards.seasonComparison.yearALabel')} ({formatNumber(comparisonData.year_a, { useGrouping: false })})
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        {t('reportsPage.cards.seasonComparison.yearBLabel')} ({formatNumber(comparisonData.year_b, { useGrouping: false })})
                      </th>
                      <th className="py-2.5 px-3 text-right">{t('reportsPage.cards.seasonComparison.deltaCol')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand-200">
                    {comparisonData.metrics.map((m) => {
                      const fmt = (val: number) => (m.is_money ? formatINR(val) : `${val} kg`);
                      const sign = m.delta_val > 0 ? '+' : '';
                      const pct =
                        m.delta_pct !== null
                          ? ` (${m.delta_pct > 0 ? '+' : ''}${m.delta_pct}%)`
                          : '';
                      const metricTitleMap = {
                        harvest_kg: t('reportsPdf.harvestedWeightLabel'),
                        total_cost_paise: t('reportsPdf.totalCostLabel'),
                        net_revenue_paise: t('reportsPdf.netRevenueLabel'),
                        net_profit_paise: t('reportsPdf.grossProfitLabel'),
                        cost_per_kg_paise: t('reportsPdf.costPerKgLabel')
                      };
                      return (
                        <tr key={m.key}>
                          <td className="py-2.5 px-3 font-medium text-ink-900">
                            {metricTitleMap[m.key]}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{fmt(m.year_a_val)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{fmt(m.year_b_val)}</td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                              m.delta_val >= 0 ? 'text-brand-700' : 'text-red-600'
                            }`}
                          >
                            {`${sign}${fmt(m.delta_val)}${pct}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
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
