import React, { useState } from 'react';
import { Plus, RotateCcw, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useReverseWorkerPayment,
  useWorkerPayments,
  useWorkers,
  type WorkerItem,
  type WorkerPaymentItem
} from '../api/workersAndAttendance';
import { PayWorkerSheet } from '../components/domain/PayWorkerSheet';
import { SyncStatusBadge } from '../components/domain/SyncStatusBadge';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, notify } from '../components/ui';
import { useCapability } from '../hooks/useCapability';
import { formatDate } from '../lib/format';
import { formatINR } from '../lib/money';
import { enumLabel } from '../lib/enums';
import { useSeasonFilter } from '../lib/season';

export default function Payments() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();
  const canPay = useCapability('payment.write');

  const { data: workers } = useWorkers();
  const { data: payments, isLoading } = useWorkerPayments();
  const reversePayment = useReverseWorkerPayment();

  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [payTarget, setPayTarget] = useState<WorkerItem | null>(null);
  const [reverseTarget, setReverseTarget] = useState<WorkerPaymentItem | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const handleReverseConfirm = async () => {
    if (!reverseTarget || reverseReason.trim().length < 2) return;
    try {
      await reversePayment.mutateAsync({ id: reverseTarget.id, reason: reverseReason.trim() });
      notify.success(t('workersPage.reversedPaymentMsg'));
      setReverseTarget(null);
      setReverseReason('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workersPage.tabPayments')}
        subtitle={t('workersPage.subtitle')}
        action={
          canPay && workers && workers.length > 0 ? (
            <div className="flex items-center gap-2">
              <Select
                value={selectedWorkerId}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                placeholder={t('workersPage.title')}
                options={workers.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${formatINR(w.balance_paise)})`
                }))}
              />
              <Button
                variant="primary"
                disabled={!selectedWorkerId}
                onClick={() => {
                  const found = workers.find((w) => w.id === selectedWorkerId);
                  if (found) setPayTarget(found);
                }}
              >
                {t('workersPage.payWorker')}
              </Button>
            </div>
          ) : null
        }
      />

      {isLoading ? (
        <Card className="h-48 animate-pulse bg-sand-100" />
      ) : !payments || payments.length === 0 ? (
        <EmptyState
          icon={<Wallet className="w-6 h-6" aria-hidden="true" />}
          title={t('workersPage.paymentsEmpty')}
          hint={t('workersPage.subtitle')}
          action={
            canPay ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => navigate(withSeason('/workers'))}
              >
                {t('workersPage.title')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {payments.map((p) => (
            <Card key={p.id} padding="md" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <button
                type="button"
                className="text-left min-w-0 flex-1"
                onClick={() => navigate(withSeason(`/workers/${p.worker_id}`))}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`font-semibold text-sm ${
                      p.status === 'reversed' || p.status === 'void'
                        ? 'line-through text-ink-500'
                        : 'text-ink-900'
                    }`}
                  >
                    {p.worker_name ?? t('common.workerRole')}
                  </span>
                  <Badge tone="neutral">{enumLabel(t, 'paymentType', p.type)}</Badge>
                  <SyncStatusBadge recordId={p.id} compact />
                  {p.status === 'reversed' ? (
                    <Badge tone="warning">{t('workersPage.reversedBadge')}</Badge>
                  ) : null}
                  {p.is_reversal ? (
                    <Badge tone="danger">{t('expensesPage.reversalEntryBadge')}</Badge>
                  ) : null}
                </div>
                <div className="text-caption text-ink-500">
                  {formatDate(p.payment_date)} • {enumLabel(t, 'paymentMode', p.mode)}
                  {p.reversal_reason ? ` • ${p.reversal_reason}` : ''}
                </div>
              </button>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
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
                      setReverseTarget(p);
                      setReverseReason('');
                    }}
                  >
                    {t('workersPage.reversePaymentAction')}
                  </Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      {payTarget ? (
        <PayWorkerSheet
          open={Boolean(payTarget)}
          onClose={() => setPayTarget(null)}
          worker={payTarget}
        />
      ) : null}

      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={t('workersPage.reversePaymentTitle')}
        description={t('workersPage.reversePaymentWarning')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReverseTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={reversePayment.isPending}
              disabled={reverseReason.trim().length < 2}
              onClick={() => void handleReverseConfirm()}
            >
              {t('workersPage.reversePaymentAction')}
            </Button>
          </div>
        }
      >
        <Input
          label={t('expensesPage.reverseReasonLabel')}
          value={reverseReason}
          onChange={(e) => setReverseReason(e.target.value)}
          required
        />
      </Modal>
    </div>
  );
}
