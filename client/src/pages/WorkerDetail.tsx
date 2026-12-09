import React, { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, KeyRound, Printer, Trash2, Wallet } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useArchiveWorker,
  useAttendanceList,
  useUpdateWorker,
  useWorkerLedger,
  type WorkerFormPayload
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
  const updateWorker = useUpdateWorker(id ?? '');
  const archiveWorker = useArchiveWorker(id ?? '');

  const [tab, setTab] = useState('days');
  const [payOpen, setPayOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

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
          {new Date(row.date).toLocaleDateString('en-IN')}
        </span>
      )
    },
    {
      key: 'type',
      header: t('workersPage.payType'),
      render: (row) => <Badge tone="neutral">{row.payment_type ?? 'payment'}</Badge>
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                      {new Date(day.work_date).toLocaleDateString('en-IN', {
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
        paymentRows.length === 0 ? (
          <SectionCard title={t('workersPage.tabPayments')}>
            <EmptyState
              icon={<Wallet className="w-6 h-6" aria-hidden="true" />}
              title={t('workersPage.paymentsEmpty')}
              hint={t('workersPage.subtitle')}
            />
          </SectionCard>
        ) : (
          <>
            <div className="hidden md:block">
              <Table columns={paymentColumns} rows={paymentRows} rowKey={(r) => r.id} />
            </div>
            <div className="md:hidden space-y-2">
              {paymentRows.map((row) => (
                <ListCard
                  key={row.id}
                  title={row.description}
                  subtitle={new Date(row.date).toLocaleDateString('en-IN')}
                  value={formatINR(row.paid_paise)}
                  badge={<Badge tone="neutral">{formatINR(row.running_balance_paise)}</Badge>}
                />
              ))}
            </div>
          </>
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
        </SectionCard>
      ) : null}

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
