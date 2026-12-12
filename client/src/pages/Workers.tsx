import React, { useState } from 'react';
import { KeyRound, MapPin, Phone, Plus, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useCreateWorker,
  useWorkers,
  type WorkerFormPayload,
  type WorkerItem
} from '../api/workersAndAttendance';
import {
  LastResetMeta,
  ResetCredentialsModal,
  type ResetTargetUser
} from '../components/domain/ResetCredentialsModal';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  DateField,
  EmptyState,
  Input,
  MoneyInput,
  Select,
  Sheet,
  notify
} from '../components/ui';
import { useCapability } from '../hooks/useCapability';
import { formatDate } from '../lib/format';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';

function getRateSummary(worker: WorkerItem): string {
  if (worker.wage_type === 'hourly') {
    return `${formatINR(worker.hourly_rate_paise)} / hr`;
  }
  if (worker.wage_type === 'piece') {
    return `${formatINR(worker.piece_rate_paise)} / pc`;
  }
  return `${formatINR(worker.daily_rate_paise)} / day`;
}

const INITIAL_FORM: WorkerFormPayload = {
  name: '',
  phone: '',
  pin: '1234',
  village: '',
  wage_type: 'daily',
  daily_rate_paise: 40_000,
  hourly_rate_paise: 0,
  piece_rate_paise: 0,
  joining_date: new Date().toISOString().slice(0, 10)
};

export default function Workers() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();
  const canWrite = useCapability('worker.write');
  const canManageUsers = useCapability('user.manage');

  const { data: workers, isLoading, isError, refetch } = useWorkers();
  const createWorker = useCreateWorker();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [form, setForm] = useState<WorkerFormPayload>(INITIAL_FORM);
  const [resetTarget, setResetTarget] = useState<ResetTargetUser | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.phone.trim()) return;
    try {
      const created = await createWorker.mutateAsync({
        ...form,
        name: form.name.trim(),
        phone: form.phone.trim()
      });
      notify.success(t('workersPage.savedMsg'));
      setSheetOpen(false);
      navigate(withSeason(`/workers/${created.id}`));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workersPage.title')}
        subtitle={t('workersPage.subtitle')}
        action={
          canWrite ? (
            <Button
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                setForm(INITIAL_FORM);
                setSheetOpen(true);
              }}
            >
              {t('workersPage.addWorker')}
            </Button>
          ) : null
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <Card key={idx} className="h-36 animate-pulse bg-sand-100" />
          ))}
        </div>
      ) : isError ? (
        <Card className="py-8 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : !workers || workers.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" aria-hidden="true" />}
          title={t('workersPage.emptyTitle')}
          hint={t('workersPage.emptyHint')}
          action={
            canWrite ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => {
                  setForm(INITIAL_FORM);
                  setSheetOpen(true);
                }}
              >
                {t('workersPage.addWorker')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {workers.map((worker) => {
            const isAdvance = worker.balance_paise < 0;
            const isDue = worker.balance_paise > 0;

            return (
              <Card
                key={worker.id}
                interactive
                onClick={() => navigate(withSeason(`/workers/${worker.id}`))}
                className="flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-base font-semibold text-ink-900 break-words leading-snug">
                      {worker.name}
                    </h2>
                    <div className="text-caption text-ink-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      {worker.village ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" aria-hidden="true" />
                          {worker.village}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Phone className="w-3 h-3" aria-hidden="true" />
                        {worker.phone}
                      </span>
                    </div>
                  </div>
                  <Badge tone="neutral">{getRateSummary(worker)}</Badge>
                </div>

                <div
                  className={`rounded-[12px] border p-3 flex items-center justify-between gap-3 ${
                    isDue
                      ? 'bg-brand-50/50 border-brand-100'
                      : isAdvance
                        ? 'bg-amber-50/50 border-amber-600/20'
                        : 'bg-sand-50 border-sand-200'
                  }`}
                >
                  <div className="text-caption text-ink-500">
                    <div>{t('workersPage.lastPaid')}</div>
                    <div className="font-medium text-ink-700 tabular-nums">
                      {worker.last_paid_date
                        ? formatDate(worker.last_paid_date)
                        : t('workersPage.neverPaid')}
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`text-base font-bold tabular-nums ${
                        isDue
                          ? 'text-brand-700'
                          : isAdvance
                            ? 'text-amber-600'
                            : 'text-ink-700'
                      }`}
                    >
                      {formatINR(Math.abs(worker.balance_paise))}
                    </div>
                    <Badge tone={isDue ? 'success' : isAdvance ? 'warning' : 'neutral'}>
                      {isDue
                        ? t('workersPage.balanceDue')
                        : isAdvance
                          ? t('workersPage.advanceOutstanding')
                          : t('workersPage.settled')}
                    </Badge>
                    {(worker.advances_outstanding_paise ?? 0) > 0 && !isAdvance ? (
                      <div className="text-[11px] font-medium text-amber-600 tabular-nums mt-0.5">
                        {t('workersPage.advanceOutstandingLabel')}:{' '}
                        {formatINR(worker.advances_outstanding_paise)}
                      </div>
                    ) : null}
                  </div>
                </div>

                {canManageUsers ? (
                  <div
                    className="flex items-center justify-between gap-2 pt-2 border-t border-sand-200"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <LastResetMeta lastReset={worker.last_reset} className="truncate" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={<KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={(e) => {
                        e.stopPropagation();
                        setResetTarget({
                          id: worker.id,
                          name: worker.name,
                          phone: worker.phone,
                          role: 'worker'
                        });
                      }}
                      className="min-h-[36px] px-2.5 text-xs shrink-0"
                    >
                      {t('resetCredentials.resetPinBtn')}
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      {canWrite && workers && workers.length > 0 ? (
        <div className="sm:hidden sticky bottom-20 z-10 flex justify-end pointer-events-none">
          <Button
            variant="primary"
            className="pointer-events-auto min-h-[46px]"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => {
              setForm(INITIAL_FORM);
              setSheetOpen(true);
            }}
          >
            {t('workersPage.addWorker')}
          </Button>
        </div>
      ) : null}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t('workersPage.addWorker')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSheetOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={createWorker.isPending}
              onClick={(e) => void handleCreate(e)}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <Input
            label={t('workersPage.name')}
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={t('workersPage.phone')}
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              required
            />
            <Input
              label={t('workersPage.village')}
              value={form.village ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, village: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('workersPage.wageType')}
              value={form.wage_type}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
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
              value={form.joining_date ?? ''}
              onChange={(val) => setForm((prev) => ({ ...prev, joining_date: val || null }))}
            />
          </div>

          {form.wage_type === 'daily' ? (
            <MoneyInput
              label={t('workersPage.dailyRate')}
              valuePaise={form.daily_rate_paise}
              onChangePaise={(p) => setForm((prev) => ({ ...prev, daily_rate_paise: p ?? 0 }))}
            />
          ) : form.wage_type === 'hourly' ? (
            <MoneyInput
              label={t('workersPage.hourlyRate')}
              valuePaise={form.hourly_rate_paise}
              onChangePaise={(p) => setForm((prev) => ({ ...prev, hourly_rate_paise: p ?? 0 }))}
            />
          ) : (
            <MoneyInput
              label={t('workersPage.pieceRate')}
              valuePaise={form.piece_rate_paise}
              onChangePaise={(p) => setForm((prev) => ({ ...prev, piece_rate_paise: p ?? 0 }))}
            />
          )}

          <Input
            label={t('workersPage.pin')}
            maxLength={4}
            inputMode="numeric"
            value={form.pin ?? '1234'}
            onChange={(e) => setForm((prev) => ({ ...prev, pin: e.target.value }))}
          />
        </form>
      </Sheet>

      <ResetCredentialsModal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        target={resetTarget}
        mode="pin"
        endpointMode="auth"
      />
    </div>
  );
}
