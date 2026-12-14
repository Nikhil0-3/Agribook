import React, { useEffect, useState } from 'react';
import { CheckCircle2, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useRecordWorkerPayment, type WorkerItem } from '../../api/workersAndAttendance';
import { APP_NAME } from '../../lib/brand';
import { enumLabel } from '../../lib/enums';
import { formatINR } from '../../lib/money';
import {
  Button,
  DateField,
  Input,
  Modal,
  MoneyInput,
  Select,
  VoiceMicButton,
  notify
} from '../ui';

export interface PayWorkerSheetProps {
  open: boolean;
  onClose: () => void;
  worker: WorkerItem;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PayWorkerSheet({ open, onClose, worker }: PayWorkerSheetProps) {
  const { t } = useTranslation();
  const recordPayment = useRecordWorkerPayment();

  const [type, setType] = useState<'settlement' | 'advance' | 'bonus' | 'deduction'>('settlement');
  const [amountPaise, setAmountPaise] = useState<number | null>(
    worker.balance_paise > 0 ? worker.balance_paise : null
  );
  const [mode, setMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [paymentDate, setPaymentDate] = useState(todayYmd);
  const [coversFrom, setCoversFrom] = useState('');
  const [coversTo, setCoversTo] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptPaidPaise, setReceiptPaidPaise] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setReceiptPaidPaise(null);
    setType(worker.balance_paise > 0 ? 'settlement' : 'advance');
    setAmountPaise(worker.balance_paise > 0 ? worker.balance_paise : null);
    setMode('cash');
    setPaymentDate(todayYmd());
    setCoversFrom('');
    setCoversTo('');
    setNotes('');
  }, [open, worker.balance_paise]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amountPaise || amountPaise <= 0) {
      notify.error(t('workersPage.payAmount'));
      return;
    }

    try {
      await recordPayment.mutateAsync({
        worker_id: worker.id,
        type,
        amount_paise: amountPaise,
        mode,
        payment_date: paymentDate,
        covers_from: coversFrom || null,
        covers_to: coversTo || null,
        notes: notes.trim()
      });
      notify.success(t('workersPage.paidMsg'));
      setReceiptPaidPaise(amountPaise);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const whatsAppUrl =
    receiptPaidPaise !== null
      ? `https://wa.me/?text=${encodeURIComponent(
          `${APP_NAME} — ${worker.name} • ${paymentDate} • ${formatINR(
            receiptPaidPaise
          )} (${enumLabel(t, 'paymentMode', mode)})`
        )}`
      : '#';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={receiptPaidPaise !== null ? t('workersPage.receiptTitle') : t('workersPage.payTitle')}
      footer={
        receiptPaidPaise !== null ? (
          <div className="flex flex-wrap justify-end gap-2">
            <a href={whatsAppUrl} target="_blank" rel="noreferrer">
              <Button
                variant="primary"
                leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
              >
                {t('workersPage.shareWhatsApp')}
              </Button>
            </a>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={recordPayment.isPending}
              onClick={(e) => void handleSubmit(e)}
            >
              {t('workersPage.payConfirm')}
            </Button>
          </div>
        )
      }
    >
      {receiptPaidPaise !== null ? (
        <div className="rounded-card border border-brand-100 bg-brand-50 p-4 space-y-2 text-sm">
          <div className="flex items-center gap-2 text-brand-800 font-semibold">
            <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{worker.name}</span>
          </div>
          <div className="text-display-md font-bold tabular-nums text-ink-900">
            {formatINR(receiptPaidPaise)}
          </div>
          <div className="text-ink-700">
            {paymentDate} • {enumLabel(t, 'paymentMode', mode)} •{' '}
            {enumLabel(t, 'paymentType', type)}
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="rounded-lg border border-sand-200 bg-sand-50 p-3 flex items-center justify-between text-sm">
            <span className="text-ink-700">
              {worker.balance_paise < 0
                ? t('workersPage.advanceOutstanding')
                : t('workersPage.balanceDue')}
            </span>
            <strong className="tabular-nums text-ink-900">
              {formatINR(Math.abs(worker.balance_paise))}
            </strong>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('workersPage.payType')}
              value={type}
              onChange={(e) =>
                setType(e.target.value as 'settlement' | 'advance' | 'bonus' | 'deduction')
              }
              options={[
                { value: 'settlement', label: t('workersPage.typeSettlement') },
                { value: 'advance', label: t('workersPage.typeAdvance') },
                { value: 'bonus', label: t('workersPage.typeBonus') },
                { value: 'deduction', label: t('workersPage.typeDeduction') }
              ]}
            />
            <Select
              label={t('workersPage.payMode')}
              value={mode}
              onChange={(e) => setMode(e.target.value as 'cash' | 'upi' | 'bank')}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'bank', label: 'Bank' }
              ]}
            />
          </div>

          <MoneyInput
            label={t('workersPage.payAmount')}
            valuePaise={amountPaise}
            onChangePaise={setAmountPaise}
          />

          <DateField
            label={t('workersPage.payDate')}
            value={paymentDate}
            onChange={setPaymentDate}
          />

          <div className="grid grid-cols-2 gap-3">
            <DateField
              label={t('workersPage.coversFrom')}
              value={coversFrom}
              onChange={setCoversFrom}
            />
            <DateField
              label={t('workersPage.coversTo')}
              value={coversTo}
              onChange={setCoversTo}
            />
          </div>

          <div className="space-y-1.5">
            <Input
              label={t('workersPage.payNotes')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <VoiceMicButton
              active={open && receiptPaidPaise === null}
              testId="pay-worker-notes-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setNotes(trimmed);
              }}
            />
          </div>
        </form>
      )}
    </Modal>
  );
}
