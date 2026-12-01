import React, { useState } from 'react';
import { Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useWorkerPayments,
  useWorkers,
  type WorkerItem
} from '../api/workersAndAttendance';
import { PayWorkerSheet } from '../components/domain/PayWorkerSheet';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, ListCard, Select } from '../components/ui';
import { useCapability } from '../hooks/useCapability';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';

export default function Payments() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();
  const canPay = useCapability('payment.write');

  const { data: workers } = useWorkers();
  const { data: payments, isLoading } = useWorkerPayments();

  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [payTarget, setPayTarget] = useState<WorkerItem | null>(null);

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
        />
      ) : (
        <div className="space-y-2">
          {payments.map((p) => (
            <ListCard
              key={p.id}
              title={p.worker_name ?? t('common.workerRole')}
              subtitle={`${new Date(p.payment_date).toLocaleDateString('en-IN')} • ${p.mode.toUpperCase()}`}
              value={formatINR(p.amount_paise)}
              badge={<Badge tone="neutral">{p.type}</Badge>}
              onClick={() => navigate(withSeason(`/workers/${p.worker_id}`))}
            />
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
    </div>
  );
}
