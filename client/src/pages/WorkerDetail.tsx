import React, { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, KeyRound, Plus, Printer, RotateCcw, Trash2, Wallet } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useAddWorkerRate,
  useArchiveWorker,
  useAttendanceList,
  useReverseWorkerPayment,
  useUpdateWorker,
  useWorkerLedger,
  useWorkerPayments,
  useWorkerRates,
  type WorkerFormPayload,
  type WorkerPaymentItem
} from '../api/workersAndAttendance';
import { PayWorkerSheet } from '../components/domain/PayWorkerSheet';
import {
  LastResetMeta,
  ResetCredentialsModal
} from '../components/domain/ResetCredentialsModal';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateField,
  EmptyState,
  Input,
  ListCard,
  Modal,
  MoneyInput,
  SectionCard,
  Select,
  StatCard,
  Table,
  Tabs,
  UpdatingBadge,
  notify,
  type TableColumn
} from '../components/ui';
import { useCapability } from '../hooks/useCapability';
import { enumLabel } from '../lib/enums';
import { formatDate } from '../lib/format';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';

export default function WorkerDetail() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();
  const canWrite = useCapability('worker.write');
  const canPay = useCapability('payment.write');
  const canManageUsers = useCapability('user.manage');

  const {
    data: ledger,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt,
    refetch
  } = useWorkerLedger(id);
  const { data: allDays } = useAttendanceList({ worker_id: id });
  const { data: workerPayments } = useWorkerPayments(id);
  const { data: workerRates } = useWorkerRates(id);
  const updateWorker = useUpdateWorker(id ?? '');
  const archiveWorker = useArchiveWorker(id ?? '');
  const reversePayment = useReverseWorkerPayment();
  const addWorkerRate = useAddWorkerRate(id ?? '');

  const [tab, setTab] = useState('days');
  const [payOpen, setPayOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const [reversePayTarget, setReversePayTarget] = useState<WorkerPaymentItem | null>(null);
  const [reversePayReason, setReversePayReason] = useState('');

  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [rateEffectiveFrom, setRateEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [rateWageType, setRateWageType] = useState<'daily' | 'hourly' | 'piece'>('daily');
  const [rateDailyPaise, setRateDailyPaise] = useState<number | null>(40_000);
  const [rateHourlyPaise, setRateHourlyPaise] = useState<number | null>(0);
  const [ratePiecePaise, setRatePiecePaise] = useState<number | null>(0);
  const [rateNote, setRateNote] = useState('');

  const [profileForm, setProfileForm] = useState<WorkerFormPayload>({
    name: '',
    phone: '',
    village: '',
    wage_type: 'daily',
    daily_rate_paise: 0,
    hourly_rate_paise: 0,
    piece_rate_paise: 0,
    joining_date: null
  });

  useEffect(() => {
    if (!ledger?.worker) return;
    const w = ledger.worker;
    setProfileForm({
      name: w.name,
      phone: w.phone,
      village: w.village,
      wage_type: w.wage_type,
      daily_rate_paise: w.daily_rate_paise,
      hourly_rate_paise: w.hourly_rate_paise,
      piece_rate_paise: w.piece_rate_paise,
      joining_date: w.joining_date ? w.joining_date.slice(0, 10) : null
    });
  }, [ledger?.worker]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateWorker.mutateAsync(profileForm);
      notify.success(t('workersPage.updatedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleArchive = async () => {
    try {
      await archiveWorker.mutateAsync('Archived from worker profile');
      notify.success(t('workersPage.archivedMsg'));
      navigate(withSeason('/workers'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleReversePaymentConfirm = async () => {
    if (!reversePayTarget || reversePayReason.trim().length < 2) return;
    try {
      await reversePayment.mutateAsync({
        id: reversePayTarget.id,
        reason: reversePayReason.trim()
      });
      notify.success(t('workersPage.reversedPaymentMsg'));
      setReversePayTarget(null);
      setReversePayReason('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleSaveNewRate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addWorkerRate.mutateAsync({
        effective_from: rateEffectiveFrom,
        wage_type: rateWageType,
        daily_rate_paise: rateDailyPaise ?? 0,
        hourly_rate_paise: rateHourlyPaise ?? 0,
        piece_rate_paise: ratePiecePaise ?? 0,
        note: rateNote.trim()
      });
      notify.success(t('workersPage.rateAddedMsg'));
      setRateModalOpen(false);
      setRateNote('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  if (isLoading) {
    return <Card className="h-56 animate-pulse bg-sand-100" />;
  }

  if (isError || !ledger) {
    return (
      <Card className="py-10 text-center space-y-3">
        <p className="text-sm text-red-600">{t('plots.loadError')}</p>
        <div className="flex justify-center gap-2">
          <Button variant="secondary" onClick={() => navigate(withSeason('/workers'))}>
            {t('workersPage.title')}
          </Button>
          <Button variant="primary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      </Card>
    );
  }

  const { worker } = ledger;
  const isAdvance = ledger.balance_paise < 0;
  const isDue = ledger.balance_paise > 0;

  const paymentRows = ledger.entries.filter((e) => e.kind === 'payment');

  const paymentColumns: TableColumn<(typeof paymentRows)[number]>[] = [
    {
      key: 'date',
      header: t('ledger.colDate'),
      render: (row) => (
        <span className="tabular-nums">
          {formatDate(row.date)}
        </span>
      )
    },
    {
      key: 'type',
      header: t('workersPage.payType'),
      render: (row) => (
        <Badge tone="neutral">{enumLabel(t, 'paymentType', row.payment_type ?? 'payment')}</Badge>
      )
    },
    {
      key: 'desc',
      header: t('ledger.colDescription'),
      render: (row) => <span className="text-ink-900">{row.description}</span>
    },
    {
      key: 'amount',
      header: t('workersPage.payAmount'),
      align: 'right',
      render: (row) => (
        <span className="tabular-nums font-semibold text-ink-900">
          {formatINR(row.paid_paise)}
        </span>
      )
    },
    {
      key: 'balance',
      header: t('ledger.colBalance'),
      align: 'right',
      render: (row) => (
        <span className="tabular-nums font-bold text-ink-900">
          {formatINR(row.running_balance_paise)}
        </span>
      )
    }
  ];

  return (
    <div className="space-y-6">
      <div className="md:hidden">
        <Link
          to={withSeason('/workers')}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-brand-700"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{t('workersPage.title')}</span>
        </Link>
      </div>

      <PageHeader
        title={worker.name}
        subtitle={[worker.village, worker.phone, worker.wage_type].filter(Boolean).join(' • ')}
        breadcrumbs={[
          { label: t('workersPage.title'), to: withSeason('/workers') },
          { label: worker.name }
        ]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <UpdatingBadge
              isFetching={isFetching}
              isPaused={isPaused}
              isFetchedAfterMount={isFetchedAfterMount}
              isError={isError}
              dataUpdatedAt={dataUpdatedAt}
            />
            <Link to={withSeason(`/workers/${worker.id}/statement`)}>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              >
                {t('workersPage.printStatement')}
              </Button>
            </Link>
            {canPay ? (
              <Button
                variant="primary"
                leftIcon={<Wallet className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setPayOpen(true)}
              >
                {t('workersPage.payWorker')}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label={t('workersPage.wagesEarned')}
          value={formatINR(ledger.wages_earned_paise)}
          tone="success"
        />
        <StatCard
          label={t('workersPage.totalPaid')}
          value={formatINR(ledger.payments_made_paise)}
          tone="info"
        />
        <StatCard
          label={
            isAdvance ? t('workersPage.advanceOutstanding') : t('workersPage.balanceDue')
          }
          value={formatINR(Math.abs(ledger.balance_paise))}
          tone={isDue ? 'success' : isAdvance ? 'warning' : 'neutral'}
        />
        <StatCard
          label={t('workersPage.advanceOutstandingLabel')}
          value={formatINR(ledger.advances_outstanding_paise ?? worker.advances_outstanding_paise ?? 0)}
          tone={
            (ledger.advances_outstanding_paise ?? worker.advances_outstanding_paise ?? 0) > 0
              ? 'warning'
              : 'neutral'
          }
        />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'days', label: t('workersPage.tabDays') },
          { value: 'payments', label: t('workersPage.tabPayments') },
          { value: 'profile', label: t('workersPage.tabProfile') }
        ]}
      />

      {tab === 'days' ? (
        <SectionCard title={t('workersPage.tabDays')}>
          {!allDays || allDays.length === 0 ? (
            <EmptyState
              icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
              title={t('workersPage.daysEmpty')}
              hint={t('attendancePage.subtitle')}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {allDays.map((day) => (
                <div
                  key={day.id}
                  className="rounded-lg border border-sand-200 bg-sand-50 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-ink-900">
                      {formatDate(day.work_date, {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </div>
                    <div className="text-caption text-ink-500 truncate">
                      {day.crop_name ?? t('common.cropFallback')} •{' '}
                      {day.employer_type === 'partner'
                        ? t('common.partnerRole')
                        : t('expensesPage.farmerOption')}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold tabular-nums text-ink-900">
                      {formatINR(day.wage_paise + day.overtime_paise)}
                    </div>
                    <Badge tone={day.status === 'approved' ? 'success' : 'info'}>
                      {day.day_fraction === 1
                        ? t('attendancePage.fullDay')
                        : t('attendancePage.halfDay')}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      ) : null}

      {tab === 'payments' ? (
        paymentRows.length === 0 && (!workerPayments || workerPayments.length === 0) ? (
          <SectionCard title={t('workersPage.tabPayments')}>
            <EmptyState
              icon={<Wallet className="w-6 h-6" aria-hidden="true" />}
              title={t('workersPage.paymentsEmpty')}
              hint={t('workersPage.subtitle')}
            />
          </SectionCard>
        ) : (
          <div className="space-y-4">
            {workerPayments && workerPayments.length > 0 ? (
              <SectionCard title={t('workersPage.tabPayments')}>
                <div className="divide-y divide-sand-200">
                  {workerPayments.map((p) => (
                    <div
                      key={p.id}
                      className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge tone={p.type === 'advance' ? 'warning' : 'neutral'}>
                            {enumLabel(t, 'paymentType', p.type)}
                          </Badge>
                          <span className="text-ink-900 font-medium">
                            {formatDate(p.payment_date)} •{' '}
                            {enumLabel(t, 'paymentMode', p.mode)}
                          </span>
                          {p.status === 'reversed' ? (
                            <Badge tone="warning">{t('workersPage.reversedBadge')}</Badge>
                          ) : null}
                          {p.is_reversal ? (
                            <Badge tone="danger">{t('expensesPage.reversalEntryBadge')}</Badge>
                          ) : null}
                        </div>
                        {p.notes || p.reversal_reason ? (
                          <div className="text-caption text-ink-500">
                            {[p.notes, p.reversal_reason].filter(Boolean).join(' • ')}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-bold tabular-nums ${
                            p.amount_paise < 0 ? 'text-red-600' : 'text-ink-900'
                          }`}
                        >
                          {formatINR(p.amount_paise)}
                        </span>
                        {canPay && p.status === 'posted' && !p.is_reversal ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<RotateCcw className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />}
                            onClick={() => {
                              setReversePayTarget(p);
                              setReversePayReason('');
                            }}
                          >
                            {t('workersPage.reversePaymentAction')}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            ) : null}

            <div className="hidden md:block">
              <Table columns={paymentColumns} rows={paymentRows} rowKey={(r) => r.id} />
            </div>
            <div className="md:hidden space-y-2">
              {paymentRows.map((row) => (
                <ListCard
                  key={row.id}
                  title={row.description}
                  subtitle={formatDate(row.date)}
                  value={formatINR(row.paid_paise)}
                  badge={<Badge tone="neutral">{formatINR(row.running_balance_paise)}</Badge>}
                />
              ))}
            </div>
          </div>
        )
      ) : null}

      {tab === 'profile' ? (
        <SectionCard
          title={t('workersPage.tabProfile')}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {canManageUsers && worker.is_active ? (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => setResetOpen(true)}
                >
                  {t('resetCredentials.resetPinBtn')}
                </Button>
              ) : null}
              {canWrite && worker.is_active ? (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                  onClick={() => setArchiveOpen(true)}
                >
                  {t('workersPage.archiveWorker')}
                </Button>
              ) : null}
            </div>
          }
        >
          <div className="mb-4 pb-3 border-b border-sand-200 flex items-center justify-between gap-2 flex-wrap">
            <LastResetMeta lastReset={worker.last_reset} />
          </div>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4 max-w-xl">
            <Input
              label={t('workersPage.name')}
              value={profileForm.name}
              disabled={!canWrite}
              onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label={t('workersPage.phone')}
                value={profileForm.phone}
                disabled={!canWrite}
                onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
              />
              <Input
                label={t('workersPage.village')}
                value={profileForm.village ?? ''}
                disabled={!canWrite}
                onChange={(e) => setProfileForm((p) => ({ ...p, village: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label={t('workersPage.wageType')}
                value={profileForm.wage_type}
                disabled={!canWrite}
                onChange={(e) =>
                  setProfileForm((p) => ({
                    ...p,
                    wage_type: e.target.value as 'daily' | 'hourly' | 'piece'
                  }))
                }
                options={[
                  { value: 'daily', label: t('workersPage.wageDaily') },
                  { value: 'hourly', label: t('workersPage.wageHourly') },
                  { value: 'piece', label: t('workersPage.wagePiece') }
                ]}
              />
              <DateField
                label={t('workersPage.joiningDate')}
                value={profileForm.joining_date ?? ''}
                disabled={!canWrite}
                onChange={(val) =>
                  setProfileForm((p) => ({ ...p, joining_date: val || null }))
                }
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <MoneyInput
                label={t('workersPage.dailyRate')}
                valuePaise={profileForm.daily_rate_paise}
                disabled={!canWrite}
                onChangePaise={(val) =>
                  setProfileForm((p) => ({ ...p, daily_rate_paise: val ?? 0 }))
                }
              />
              <MoneyInput
                label={t('workersPage.hourlyRate')}
                valuePaise={profileForm.hourly_rate_paise}
                disabled={!canWrite}
                onChangePaise={(val) =>
                  setProfileForm((p) => ({ ...p, hourly_rate_paise: val ?? 0 }))
                }
              />
              <MoneyInput
                label={t('workersPage.pieceRate')}
                valuePaise={profileForm.piece_rate_paise}
                disabled={!canWrite}
                onChangePaise={(val) =>
                  setProfileForm((p) => ({ ...p, piece_rate_paise: val ?? 0 }))
                }
              />
            </div>
            {canWrite ? (
              <Button variant="primary" loading={updateWorker.isPending}>
                {t('common.save')}
              </Button>
            ) : null}
          </form>

          <div className="mt-8 pt-6 border-t border-sand-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-ink-900">
                {t('workersPage.rateHistoryTitle')}
              </h3>
              {canWrite ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => {
                    setRateWageType(worker.wage_type);
                    setRateDailyPaise(worker.daily_rate_paise);
                    setRateHourlyPaise(worker.hourly_rate_paise);
                    setRatePiecePaise(worker.piece_rate_paise);
                    setRateEffectiveFrom(new Date().toISOString().slice(0, 10));
                    setRateNote('');
                    setRateModalOpen(true);
                  }}
                >
                  {t('workersPage.addRateBtn')}
                </Button>
              ) : null}
            </div>
            {workerRates && workerRates.length > 0 ? (
              <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-sand-50">
                {workerRates.map((r) => {
                  const activeRate =
                    r.wage_type === 'hourly'
                      ? r.hourly_rate_paise
                      : r.wage_type === 'piece'
                        ? r.piece_rate_paise
                        : r.daily_rate_paise;
                  return (
                    <div
                      key={r.id}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-ink-900 tabular-nums">
                          {t('workersPage.rateEffectiveFrom')}:{' '}
                          {formatDate(r.effective_from)}
                        </div>
                        {r.note ? <div className="text-caption text-ink-500">{r.note}</div> : null}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge tone="neutral">{enumLabel(t, 'wageType', r.wage_type)}</Badge>
                        <span className="font-bold tabular-nums text-brand-800">
                          {formatINR(activeRate)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      <Modal
        open={Boolean(reversePayTarget)}
        onClose={() => setReversePayTarget(null)}
        title={t('workersPage.reversePaymentTitle')}
        description={t('workersPage.reversePaymentWarning')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReversePayTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={reversePayment.isPending}
              disabled={reversePayReason.trim().length < 2}
              onClick={() => void handleReversePaymentConfirm()}
            >
              {t('workersPage.reversePaymentAction')}
            </Button>
          </div>
        }
      >
        <Input
          label={t('expensesPage.reverseReasonLabel')}
          value={reversePayReason}
          onChange={(e) => setReversePayReason(e.target.value)}
          required
        />
      </Modal>

      <Modal
        open={rateModalOpen}
        onClose={() => setRateModalOpen(false)}
        title={t('workersPage.addRateBtn')}
      >
        <form onSubmit={(e) => void handleSaveNewRate(e)} className="space-y-4">
          <DateField
            label={t('workersPage.rateEffectiveFrom')}
            value={rateEffectiveFrom}
            onChange={setRateEffectiveFrom}
          />
          <Select
            label={t('workersPage.wageType')}
            value={rateWageType}
            onChange={(e) => setRateWageType(e.target.value as 'daily' | 'hourly' | 'piece')}
            options={[
              { value: 'daily', label: t('workersPage.wageDaily') },
              { value: 'hourly', label: t('workersPage.wageHourly') },
              { value: 'piece', label: t('workersPage.wagePiece') }
            ]}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MoneyInput
              label={t('workersPage.dailyRate')}
              valuePaise={rateDailyPaise}
              onChangePaise={setRateDailyPaise}
            />
            <MoneyInput
              label={t('workersPage.hourlyRate')}
              valuePaise={rateHourlyPaise}
              onChangePaise={setRateHourlyPaise}
            />
            <MoneyInput
              label={t('workersPage.pieceRate')}
              valuePaise={ratePiecePaise}
              onChangePaise={setRatePiecePaise}
            />
          </div>
          <Input
            label={t('workersPage.rateNoteLabel')}
            value={rateNote}
            onChange={(e) => setRateNote(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setRateModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={addWorkerRate.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>

      <PayWorkerSheet open={payOpen} onClose={() => setPayOpen(false)} worker={worker} />

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={() => void handleArchive()}
        title={t('workersPage.archiveConfirmTitle')}
        consequence={t('workersPage.archiveConfirmBody')}
        confirmLabel={t('workersPage.archiveWorker')}
        destructive
        requireTypedText={t('workersPage.archiveWord')}
        loading={archiveWorker.isPending}
      />

      <ResetCredentialsModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        target={{ id: worker.id, name: worker.name, phone: worker.phone, role: 'worker' }}
        mode="pin"
        endpointMode="auth"
      />
    </div>
  );
}
