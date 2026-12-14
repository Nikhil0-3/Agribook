import React, { useState } from 'react';
import { Clock, MessageCircle, Plus, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useReceivables,
  useRecordSaleReceipt
} from '../../api/salesAndReceivables';
import { useCapability } from '../../hooks/useCapability';
import { formatDate } from '../../lib/format';
import { formatINR } from '../../lib/money';
import {
  Badge,
  Button,
  Card,
  DateField,
  EmptyState,
  Input,
  Modal,
  MoneyInput,
  Select,
  Textarea,
  UpdatingBadge,
  VoiceMicButton,
  notify
} from '../ui';

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ReceivablesSection() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const canWrite = useCapability('sale.write');
  const {
    data,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt
  } = useReceivables();
  const recordReceipt = useRecordSaleReceipt();

  const [receiptSale, setReceiptSale] = useState<{
    id: string;
    buyer_name: string;
    outstanding_paise: number;
  } | null>(null);
  const [amountPaise, setAmountPaise] = useState<number | null>(null);
  const [mode, setMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [receivedOn, setReceivedOn] = useState(todayYmd);
  const [refNote, setRefNote] = useState('');
  const [reminderOverrides, setReminderOverrides] = useState<Record<string, string>>({});

  const handleSave = async () => {
    if (!receiptSale || !amountPaise || amountPaise <= 0) return;
    try {
      await recordReceipt.mutateAsync({
        saleId: receiptSale.id,
        amount_paise: amountPaise,
        mode,
        received_on: receivedOn,
        reference: refNote.trim()
      });
      notify.success(t('salesPage.receiptSavedMsg'));
      setReceiptSale(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  if (isLoading || (!data && isFetching)) {
    return <Card className="h-44 animate-pulse bg-sand-100" />;
  }

  if (!data || data.buyers.length === 0) {
    return (
      <EmptyState
        icon={<Wallet className="w-6 h-6" aria-hidden="true" />}
        title={t('salesPage.receivablesEmptyTitle')}
        hint={t('salesPage.receivablesEmptyHint')}
        action={
          <Button
            variant="primary"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => navigate('/crops')}
          >
            {t('salesPage.addSale')}
          </Button>
        }
      />
    );
  }

  const total = Math.max(1, data.summary.total_outstanding_paise);
  const pct = (val: number) => `${Math.round((val / total) * 100)}%`;

  return (
    <div className="space-y-6">
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-ink-700">
              {t('salesPage.totalOutstanding')}
            </span>
            <UpdatingBadge
              isFetching={isFetching}
              isPaused={isPaused}
              isFetchedAfterMount={isFetchedAfterMount}
              isError={isError}
              dataUpdatedAt={dataUpdatedAt}
            />
          </div>
          <span className="text-display-md font-bold tabular-nums text-red-600">
            {formatINR(data.summary.total_outstanding_paise)}
          </span>
        </div>

        {/* Ageing buckets bar */}
        <div className="h-3 w-full rounded-chip overflow-hidden bg-sand-100 flex">
          <div
            className="bg-brand-500 h-full"
            style={{ width: pct(data.summary.bucket_0_15_paise) }}
          />
          <div
            className="bg-blue-600 h-full"
            style={{ width: pct(data.summary.bucket_16_30_paise) }}
          />
          <div
            className="bg-amber-600 h-full"
            style={{ width: pct(data.summary.bucket_31_60_paise) }}
          />
          <div
            className="bg-red-600 h-full"
            style={{ width: pct(data.summary.bucket_60_plus_paise) }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-caption">
          <div className="flex items-center justify-between bg-sand-50 rounded px-2.5 py-1.5">
            <span className="text-ink-500">{t('salesPage.age0_15')}</span>
            <strong className="tabular-nums text-ink-900">
              {formatINR(data.summary.bucket_0_15_paise)}
            </strong>
          </div>
          <div className="flex items-center justify-between bg-sand-50 rounded px-2.5 py-1.5">
            <span className="text-ink-500">{t('salesPage.age16_30')}</span>
            <strong className="tabular-nums text-ink-900">
              {formatINR(data.summary.bucket_16_30_paise)}
            </strong>
          </div>
          <div className="flex items-center justify-between bg-sand-50 rounded px-2.5 py-1.5">
            <span className="text-ink-500">{t('salesPage.age31_60')}</span>
            <strong className="tabular-nums text-ink-900">
              {formatINR(data.summary.bucket_31_60_paise)}
            </strong>
          </div>
          <div className="flex items-center justify-between bg-sand-50 rounded px-2.5 py-1.5">
            <span className="text-ink-500">{t('salesPage.age60plus')}</span>
            <strong className="tabular-nums text-red-600">
              {formatINR(data.summary.bucket_60_plus_paise)}
            </strong>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.buyers.map((buyer, buyerIdx) => {
          const defaultReminderText = `नमस्कार ${buyer.buyer_name}, कृषी मालाचे ${formatINR(
            buyer.outstanding_paise
          )} रुपये येणे बाकी आहेत (${buyer.oldest_age_days} दिवसांपासून). कृपया पेमेंट करावे.`;
          const reminderText = reminderOverrides[buyer.buyer_name] ?? defaultReminderText;
          const waUrl = `https://wa.me/?text=${encodeURIComponent(reminderText)}`;

          return (
            <Card key={buyer.buyer_name} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-ink-900">{buyer.buyer_name}</h3>
                  <div className="flex items-center gap-2 text-caption text-ink-500 mt-0.5">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('salesPage.daysOld', { days: buyer.oldest_age_days })}</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold tabular-nums text-red-600">
                    {formatINR(buyer.outstanding_paise)}
                  </div>
                  <Badge tone={buyer.oldest_age_days > 30 ? 'danger' : 'warning'}>
                    {buyer.sales.length} lots
                  </Badge>
                </div>
              </div>

              <div className="divide-y divide-sand-200 border-t border-sand-200 pt-2">
                {buyer.sales.map((s) => (
                  <div
                    key={s.id}
                    className="py-2 flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink-900 truncate">
                        {s.crop_name ?? 'Sale'} •{' '}
                        {formatDate(s.sale_date)}
                      </div>
                      <div className="text-caption text-ink-500 tabular-nums">
                        {formatINR(s.outstanding_paise)} / {formatINR(s.net_paise)}
                      </div>
                    </div>
                    {canWrite ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="print:hidden"
                        onClick={() => {
                          setReceiptSale({
                            id: s.id,
                            buyer_name: buyer.buyer_name,
                            outstanding_paise: s.outstanding_paise
                          });
                          setAmountPaise(s.outstanding_paise);
                          setMode('cash');
                          setReceivedOn(todayYmd());
                          setRefNote('');
                        }}
                      >
                        {t('salesPage.recordReceipt')}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-sand-200">
                <div className="space-y-1.5">
                  <Textarea
                    label={t('salesPage.reminderMessageLabel')}
                    rows={2}
                    value={reminderText}
                    onChange={(e) =>
                      setReminderOverrides((prev) => ({
                        ...prev,
                        [buyer.buyer_name]: e.target.value
                      }))
                    }
                  />
                  <VoiceMicButton
                    testId={`receivable-reminder-voice-mic-btn-${buyerIdx}`}
                    onTranscriptFinal={(transcript) => {
                      const trimmed = transcript.trim();
                      if (!trimmed) return;
                      setReminderOverrides((prev) => ({
                        ...prev,
                        [buyer.buyer_name]: trimmed
                      }));
                    }}
                  />
                </div>
                <a href={waUrl} target="_blank" rel="noreferrer" className="block">
                  <Button
                    variant="secondary"
                    fullWidth
                    leftIcon={<MessageCircle className="w-4 h-4 text-brand-700" aria-hidden="true" />}
                  >
                    {t('salesPage.whatsappReminder')}
                  </Button>
                </a>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={Boolean(receiptSale)}
        onClose={() => setReceiptSale(null)}
        title={t('salesPage.receiptModalTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReceiptSale(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={recordReceipt.isPending}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {receiptSale ? (
            <div className="rounded-lg bg-sand-50 border border-sand-200 p-3 flex items-center justify-between text-sm">
              <span className="text-ink-700">{receiptSale.buyer_name}</span>
              <strong className="tabular-nums text-ink-900">
                {formatINR(receiptSale.outstanding_paise)}
              </strong>
            </div>
          ) : null}
          <MoneyInput
            label={t('salesPage.receiptAmount')}
            valuePaise={amountPaise}
            onChangePaise={setAmountPaise}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('salesPage.receiptMode')}
              value={mode}
              onChange={(e) => setMode(e.target.value as 'cash' | 'upi' | 'bank')}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'bank', label: 'Bank' }
              ]}
            />
            <DateField
              label={t('salesPage.receiptDate')}
              value={receivedOn}
              onChange={setReceivedOn}
            />
          </div>
          <div className="space-y-1.5">
            <Input
              label={t('salesPage.receiptRef')}
              value={refNote}
              onChange={(e) => setRefNote(e.target.value)}
            />
            <VoiceMicButton
              active={Boolean(receiptSale)}
              testId="receivable-ref-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setRefNote(trimmed);
              }}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
