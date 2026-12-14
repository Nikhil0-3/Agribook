import React, { useMemo, useState } from 'react';
import { Plus, ReceiptIndianRupee, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useRecordSaleReceipt,
  useReverseSale,
  useSales,
  useVoidSale,
  type SaleItem
} from '../../api/salesAndReceivables';
import { useCapability } from '../../hooks/useCapability';
import { enumLabel } from '../../lib/enums';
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
  SectionCard,
  Select,
  VoiceMicButton,
  notify
} from '../ui';
import { SaleEntrySheet } from './SaleEntrySheet';
import { SyncStatusBadge } from './SyncStatusBadge';

export interface CycleSalesSectionProps {
  cycleId?: string;
  cropYear?: number | null;
  hasPartnership?: boolean;
  isSettled?: boolean;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export function CycleSalesSection({
  cycleId,
  cropYear = null,
  hasPartnership = false,
  isSettled = false
}: CycleSalesSectionProps) {
  const { t } = useTranslation();
  const canWrite = useCapability('sale.write');

  const [buyerFilter, setBuyerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [entryOpen, setEntryOpen] = useState(false);

  const [receiptTarget, setReceiptTarget] = useState<SaleItem | null>(null);
  const [receiptAmount, setReceiptAmount] = useState<number | null>(null);
  const [receiptMode, setReceiptMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [receiptDate, setReceiptDate] = useState(todayYmd);
  const [receiptRef, setReceiptRef] = useState('');

  const [voidTarget, setVoidTarget] = useState<SaleItem | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [reverseTarget, setReverseTarget] = useState<SaleItem | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const { data: sales, isLoading } = useSales({
    ...(cycleId ? { cycle_id: cycleId } : {}),
    ...(cropYear !== null ? { crop_year: cropYear } : {}),
    ...(buyerFilter.trim() ? { buyer_name: buyerFilter.trim() } : {}),
    ...(statusFilter ? { payment_status: statusFilter } : {})
  });

  const recordReceipt = useRecordSaleReceipt();
  const voidSale = useVoidSale();
  const reverseSale = useReverseSale();

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, { dateKey: string; items: SaleItem[]; netTotal: number }>();
    for (const s of sales ?? []) {
      const dateKey = s.sale_date.slice(0, 10);
      const bucket = groups.get(dateKey) ?? { dateKey, items: [], netTotal: 0 };
      bucket.items.push(s);
      if (s.status !== 'void') bucket.netTotal += s.net_paise;
      groups.set(dateKey, bucket);
    }
    return Array.from(groups.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [sales]);

  const handleSaveReceipt = async () => {
    if (!receiptTarget || !receiptAmount || receiptAmount <= 0) return;
    try {
      await recordReceipt.mutateAsync({
        saleId: receiptTarget.id,
        amount_paise: receiptAmount,
        mode: receiptMode,
        received_on: receiptDate,
        reference: receiptRef.trim()
      });
      notify.success(t('salesPage.receiptSavedMsg'));
      setReceiptTarget(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleVoidConfirm = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    try {
      await voidSale.mutateAsync({ id: voidTarget.id, reason: voidReason.trim() });
      notify.success(t('salesPage.voidedMsg'));
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleReverseConfirm = async () => {
    if (!reverseTarget || reverseReason.trim().length < 2) return;
    try {
      await reverseSale.mutateAsync({ id: reverseTarget.id, reason: reverseReason.trim() });
      notify.success(t('salesPage.reversedMsg'));
      setReverseTarget(null);
      setReverseReason('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-lg">
          <Input
            placeholder={t('salesPage.filterBuyer')}
            value={buyerFilter}
            onChange={(e) => setBuyerFilter(e.target.value)}
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: t('salesPage.allStatuses') },
              { value: 'unpaid', label: t('salesPage.statusUnpaid') },
              { value: 'partial', label: t('salesPage.statusPartial') },
              { value: 'paid', label: t('salesPage.statusPaid') }
            ]}
          />
        </div>

        {canWrite && !isSettled ? (
          <Button
            variant="primary"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setEntryOpen(true)}
          >
            {t('salesPage.addSale')}
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <Card className="h-44 animate-pulse bg-sand-100" />
      ) : groupedByDate.length === 0 ? (
        <SectionCard title={t('salesPage.tabSales')}>
          <EmptyState
            icon={<ReceiptIndianRupee className="w-6 h-6" aria-hidden="true" />}
            title={t('salesPage.emptyTitle')}
            hint={t('salesPage.emptyHint')}
            action={
              canWrite && !isSettled ? (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => setEntryOpen(true)}
                >
                  {t('salesPage.addSale')}
                </Button>
              ) : undefined
            }
          />
        </SectionCard>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map((group) => (
            <SectionCard
              key={group.dateKey}
              title={formatDate(`${group.dateKey}T00:00:00Z`, {
                day: '2-digit',
                month: 'short',
                year: 'numeric'
              })}
              action={
                <span className="text-sm font-bold text-brand-700 tabular-nums">
                  {formatINR(group.netTotal)}
                </span>
              }
            >
              <div className="divide-y divide-sand-200">
                {group.items.map((sale) => {
                  const statusTone =
                    sale.payment_status === 'paid'
                      ? ('success' as const)
                      : sale.payment_status === 'partial'
                        ? ('warning' as const)
                        : ('danger' as const);

                  return (
                    <div
                      key={sale.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-semibold ${
                              sale.status === 'void' || sale.status === 'reversed'
                                ? 'line-through text-ink-500'
                                : 'text-ink-900'
                            }`}
                          >
                            {sale.buyer_name || 'Sale'}
                          </span>
                          <Badge tone={statusTone}>
                            {t(
                              `salesPage.status${sale.payment_status.charAt(0).toUpperCase()}${sale.payment_status.slice(1)}`
                            )}
                          </Badge>
                          <Badge tone="neutral">
                            {t('enums.grade.label', {
                              grade: enumLabel(t, 'grade', sale.grade)
                            })}
                          </Badge>
                          <SyncStatusBadge recordId={sale.id} compact />
                          {sale.status === 'reversed' ? (
                            <Badge tone="warning">{t('salesPage.reversedBadge')}</Badge>
                          ) : null}
                          {sale.is_reversal ? (
                            <Badge tone="danger">{t('salesPage.reversalEntryBadge')}</Badge>
                          ) : null}
                        </div>
                        <div className="text-caption text-ink-500 flex flex-wrap gap-x-3">
                          <span>
                            {sale.quantity} {sale.unit} × {formatINR(sale.rate_paise)}
                          </span>
                          <span>
                            {t('salesPage.grossLabel')}: {formatINR(sale.gross_paise)}
                          </span>
                          {sale.reversal_reason ? <span>({sale.reversal_reason})</span> : null}
                          {sale.deductions_total_paise > 0 ? (
                            <span className="text-amber-600">
                              -{formatINR(sale.deductions_total_paise)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
                        <div className="text-right">
                          <div className="text-base font-bold tabular-nums text-ink-900">
                            {formatINR(sale.net_paise)}
                          </div>
                          {sale.outstanding_paise > 0 ? (
                            <div className="text-caption text-red-600 tabular-nums">
                              Due: {formatINR(sale.outstanding_paise)}
                            </div>
                          ) : null}
                        </div>

                        {canWrite && !isSettled && sale.status !== 'void' ? (
                          <div className="flex items-center gap-1">
                            {sale.status === 'posted' &&
                            !sale.is_reversal &&
                            sale.payment_status !== 'paid' &&
                            sale.outstanding_paise > 0 ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setReceiptTarget(sale);
                                  setReceiptAmount(sale.outstanding_paise);
                                  setReceiptMode('cash');
                                  setReceiptDate(todayYmd());
                                  setReceiptRef('');
                                }}
                              >
                                {t('salesPage.recordReceipt')}
                              </Button>
                            ) : null}
                            {sale.status === 'posted' && !sale.is_reversal ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={
                                  <RotateCcw className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                                }
                                onClick={() => {
                                  setReverseTarget(sale);
                                  setReverseReason('');
                                }}
                              >
                                {t('salesPage.reverseAction')}
                              </Button>
                            ) : null}
                            {sale.status === 'draft' ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={t('salesPage.voidSale')}
                                onClick={() => {
                                  setVoidTarget(sale);
                                  setVoidReason('');
                                }}
                              >
                                <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </SectionCard>
          ))}
        </div>
      )}

      <SaleEntrySheet
        open={entryOpen}
        onClose={() => setEntryOpen(false)}
        lockedCycleId={cycleId}
        lockedCycleHasPartnership={hasPartnership}
      />

      <Modal
        open={Boolean(receiptTarget)}
        onClose={() => setReceiptTarget(null)}
        title={t('salesPage.receiptModalTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReceiptTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={recordReceipt.isPending}
              onClick={() => void handleSaveReceipt()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {receiptTarget ? (
            <div className="rounded-lg bg-sand-50 border border-sand-200 p-3 flex items-center justify-between text-sm">
              <span className="text-ink-700">{t('salesPage.outstandingBalance')}</span>
              <strong className="tabular-nums text-ink-900">
                {formatINR(receiptTarget.outstanding_paise)}
              </strong>
            </div>
          ) : null}
          <MoneyInput
            label={t('salesPage.receiptAmount')}
            valuePaise={receiptAmount}
            onChangePaise={setReceiptAmount}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('salesPage.receiptMode')}
              value={receiptMode}
              onChange={(e) => setReceiptMode(e.target.value as 'cash' | 'upi' | 'bank')}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'bank', label: 'Bank' }
              ]}
            />
            <DateField
              label={t('salesPage.receiptDate')}
              value={receiptDate}
              onChange={setReceiptDate}
            />
          </div>
          <div className="space-y-1.5">
            <Input
              label={t('salesPage.receiptRef')}
              value={receiptRef}
              onChange={(e) => setReceiptRef(e.target.value)}
            />
            <VoiceMicButton
              active={Boolean(receiptTarget)}
              testId="cycle-sale-receipt-ref-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setReceiptRef(trimmed);
              }}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={t('salesPage.voidTitle')}
        description={t('salesPage.voidBody')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={voidSale.isPending}
              disabled={!voidReason.trim()}
              onClick={() => void handleVoidConfirm()}
            >
              {t('expensesPage.voidAction')}
            </Button>
          </div>
        }
      >
        <div className="space-y-1.5">
          <Input
            label={t('salesPage.voidReason')}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            required
          />
          <VoiceMicButton
            active={Boolean(voidTarget)}
            testId="cycle-sale-void-reason-voice-mic-btn"
            onTranscriptFinal={(transcript) => {
              const trimmed = transcript.trim();
              if (!trimmed) return;
              setVoidReason(trimmed);
            }}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={t('salesPage.reverseTitle')}
        description={t('salesPage.reverseWarning')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReverseTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={reverseSale.isPending}
              disabled={reverseReason.trim().length < 2}
              onClick={() => void handleReverseConfirm()}
            >
              {t('salesPage.reverseAction')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {reverseTarget ? (
            <div className="rounded-lg border border-sand-200 bg-sand-50 p-3 flex items-center justify-between text-sm">
              <span>{reverseTarget.buyer_name}</span>
              <strong className="tabular-nums">{formatINR(reverseTarget.net_paise)}</strong>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Input
              label={t('salesPage.reverseReasonLabel')}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
            />
            <VoiceMicButton
              active={Boolean(reverseTarget)}
              testId="cycle-sale-reverse-reason-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setReverseReason(trimmed);
              }}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
