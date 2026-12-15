import React, { useState } from 'react';
import { BookOpen, CheckCircle2, FileDown, Plus, Printer, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useCycleLedgers,
  useSettlePartnershipLedger,
  type PartnerStatementData
} from '../../api/expensesAndLedger';
import {
  usePartnerAdvances,
  useRecordPartnerAdvance,
  useReversePartnerAdvance,
  useSetOpeningBalance
} from '../../api/partnerships';
import {
  fetchSettlementReceiptHtml,
  fetchSettlementReceiptPdfBlob
} from '../../api/reports';
import { useCapability } from '../../hooks/useCapability';
import { enumLabel } from '../../lib/enums';
import { formatDate, getActiveLanguage } from '../../lib/format';
import { formatINR } from '../../lib/money';
import { openAndPrintAsyncHtml } from '../../lib/printHtml';
import { useSeasonFilter } from '../../lib/season';
import {
  Badge,
  Button,
  Card,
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
  UpdatingBadge,
  VoiceMicButton,
  notify,
  type TableColumn
} from '../ui';

export interface CycleLedgerTabProps {
  cycleId: string;
  isSettled: boolean;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

interface PartnershipLedgerViewProps {
  statement: PartnerStatementData;
  cycleId: string;
  isSettled: boolean;
}

function PartnershipLedgerView({ statement, cycleId, isSettled }: PartnershipLedgerViewProps) {
  const { t, i18n } = useTranslation();
  const { withSeason } = useSeasonFilter();
  const canWrite = useCapability('partnership.write');
  const canSettle = useCapability('partnership.settle');

  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [advKind, setAdvKind] = useState<'advance' | 'repayment'>('advance');
  const [advAmountPaise, setAdvAmountPaise] = useState<number | null>(null);
  const [advDate, setAdvDate] = useState(todayYmd);
  const [advMode, setAdvMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [advNote, setAdvNote] = useState('');

  const [openingOpen, setOpeningOpen] = useState(false);
  const [openingAmountPaise, setOpeningAmountPaise] = useState<number | null>(null);
  const [openingDir, setOpeningDir] = useState<'farmer_owes_partner' | 'partner_owes_farmer'>(
    'farmer_owes_partner'
  );
  const [openingDate, setOpeningDate] = useState(todayYmd);
  const [openingNote, setOpeningNote] = useState('');

  const [settleOpen, setSettleOpen] = useState(false);
  const [settleAmountPaise, setSettleAmountPaise] = useState<number | null>(
    Math.abs(statement.balance_paise)
  );
  const [settleTypedAmount, setSettleTypedAmount] = useState('');
  const [settleMode, setSettleMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [settleDate, setSettleDate] = useState(todayYmd);
  const [settleNote, setSettleNote] = useState('');

  const { data: partnerAdvances } = usePartnerAdvances(statement.partnership.id);
  const recordPartnerAdvance = useRecordPartnerAdvance(statement.partnership.id, cycleId);
  const reversePartnerAdvance = useReversePartnerAdvance(statement.partnership.id, cycleId);
  const setOpeningBalance = useSetOpeningBalance(statement.partnership.id, cycleId);
  const settleMutation = useSettlePartnershipLedger(statement.partnership.id, cycleId);

  const isClosed = statement.partnership.status === 'closed' || isSettled;
  const maxSettlePaise = Math.abs(statement.balance_paise);
  const typedSettlePaise = settleAmountPaise ?? 0;
  const settleExceedsBalance = typedSettlePaise > maxSettlePaise;
  const settleMissingPositive = maxSettlePaise > 0 && typedSettlePaise <= 0;
  const isPartialSettle =
    !settleExceedsBalance && typedSettlePaise > 0 && typedSettlePaise < maxSettlePaise;
  const remainingAfterSettle = Math.max(0, maxSettlePaise - typedSettlePaise);
  const expectedSettleRupees = String(Math.round(typedSettlePaise / 100));
  const settleAmountConfirmed =
    typedSettlePaise > 0 && settleTypedAmount.trim() === expectedSettleRupees;
  const isNegativeBalance = statement.balance_paise < 0;
  const settleDirectionText =
    statement.balance_paise > 0
      ? t('ledger.settleDirectionFarmerPays', {
          partner: statement.partnership.partner_name,
          sentence: statement.summary_sentence
        })
      : statement.balance_paise < 0
        ? t('ledger.settleDirectionPartnerPays', {
            partner: statement.partnership.partner_name,
            sentence: statement.summary_sentence
          })
        : t('ledger.settleDirectionZero', { sentence: statement.summary_sentence });

  const handleSaveAdvance = async () => {
    if (!advAmountPaise || advAmountPaise <= 0) {
      notify.error(t('ledger.advanceAmountLabel'));
      return;
    }
    try {
      await recordPartnerAdvance.mutateAsync({
        kind: advKind,
        amount_paise: advAmountPaise,
        advance_date: advDate,
        mode: advMode,
        note: advNote.trim()
      });
      notify.success(t('ledger.advanceSavedMsg'));
      setAdvanceOpen(false);
      setAdvAmountPaise(null);
      setAdvNote('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleSaveOpening = async () => {
    if (!openingAmountPaise || openingAmountPaise <= 0 || !openingNote.trim()) return;
    try {
      await setOpeningBalance.mutateAsync({
        amount_paise: openingAmountPaise,
        direction: openingDir,
        entry_date: openingDate,
        note: openingNote.trim()
      });
      notify.success(t('ledger.openingSavedMsg'));
      setOpeningOpen(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleDownloadReceiptPdf = async (settlementId?: string) => {
    try {
      const blob = await fetchSettlementReceiptPdfBlob(statement.partnership.id, {
        lang: 'en',
        settlement_id: settlementId,
        download: true
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `settlement-receipt-${statement.partnership.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handlePrintReceipt = (settlementId?: string) => {
    void openAndPrintAsyncHtml(
      () =>
        fetchSettlementReceiptHtml(statement.partnership.id, {
          lang: getActiveLanguage(i18n.language),
          settlement_id: settlementId
        }),
      { loadingMessage: t('reportsPage.generatingPreview') }
    ).catch((err) => {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    });
  };

  const handleSettleConfirm = async () => {
    if (settleExceedsBalance || settleMissingPositive) {
      return;
    }
    try {
      await settleMutation.mutateAsync({
        amount_paise: settleAmountPaise ?? maxSettlePaise,
        mode: settleMode,
        date: settleDate,
        note: settleNote.trim()
      });
      notify.success(isPartialSettle ? t('ledger.partialSettledMsg') : t('ledger.settledMsg'));
      setSettleTypedAmount('');
      setSettleOpen(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const columns: TableColumn<(typeof statement.lines)[number]>[] = [
    {
      key: 'date',
      header: t('ledger.colDate'),
      render: (row) => (
        <span className="tabular-nums whitespace-nowrap">
          {formatDate(row.entry_date)}
        </span>
      )
    },
    {
      key: 'narration',
      header: t('ledger.colDescription'),
      render: (row) => (
        <div className="flex items-center gap-2 flex-wrap">
          <span className={row.is_reversal ? 'text-ink-500' : 'text-ink-900 font-medium'}>
            {row.narration}
          </span>
          {row.is_reversal ? (
            <Badge tone="warning">{t('ledger.reversalBadge')}</Badge>
          ) : null}
        </div>
      )
    },
    {
      key: 'debit',
      header: t('ledger.colDebit'),
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-ink-700">
          {row.debit_paise > 0 ? formatINR(row.debit_paise) : '—'}
        </span>
      )
    },
    {
      key: 'credit',
      header: t('ledger.colCredit'),
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-brand-700 font-medium">
          {row.credit_paise > 0 ? formatINR(row.credit_paise) : '—'}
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

  const balanceTone =
    statement.balance_paise > 0
      ? ('success' as const)
      : statement.balance_paise < 0
        ? ('clay' as const)
        : ('neutral' as const);
  const advanceOutstandingPaise =
    partnerAdvances?.advance_outstanding_paise ?? statement.advance_outstanding_paise ?? 0;

  return (
    <div className="space-y-4">
      <Card className={`space-y-4 ${isNegativeBalance ? 'border-clay/30 bg-clay-50/40' : ''}`}>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            <div className="text-caption uppercase tracking-wide text-ink-500">
              {statement.partnership.partner_name} • {statement.partnership.revenue_share_pct}%
            </div>
            <h3
              className={`text-display-md font-bold tabular-nums ${
                isNegativeBalance ? 'text-clay' : 'text-ink-900'
              }`}
            >
              {statement.summary_sentence}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isClosed && canWrite && !statement.partnership.opening_balance_set ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setOpeningAmountPaise(null);
                  setOpeningDate(todayYmd());
                  setOpeningNote('');
                  setOpeningOpen(true);
                }}
              >
                {t('ledger.openingBalanceBtn')}
              </Button>
            ) : null}

            {!isClosed && canWrite ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setAdvanceOpen(true)}
              >
                {t('ledger.recordAdvanceAction')}
              </Button>
            ) : null}

            <Link to={withSeason(`/partnerships/${statement.partnership.id}/statement`)}>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              >
                {t('ledger.printStatement')}
              </Button>
            </Link>

            {!isClosed && canSettle ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                onClick={() => {
                  setSettleAmountPaise(Math.abs(statement.balance_paise));
                  setSettleDate(todayYmd());
                  setSettleNote('');
                  setSettleOpen(true);
                }}
              >
                {t('ledger.settleBtn')}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label={t('ledger.totalCredit')}
            value={formatINR(statement.total_credit_paise)}
            tone="success"
          />
          <StatCard
            label={t('ledger.totalDebit')}
            value={formatINR(statement.total_debit_paise)}
            tone="warning"
          />
          <StatCard
            label={t('ledger.netBalance')}
            value={formatINR(Math.abs(statement.balance_paise))}
            delta={statement.summary_sentence}
            tone={balanceTone}
          />
          <StatCard
            label={t('ledger.advanceOutstanding')}
            value={formatINR(advanceOutstandingPaise)}
            tone={advanceOutstandingPaise > 0 ? 'warning' : 'neutral'}
          />
        </div>
      </Card>

      {(statement.partnership.settlements?.length ?? 0) > 0 ? (
        <SectionCard title={t('ledger.settlementHistoryTitle')}>
          <div className="divide-y divide-sand-200">
            {statement.partnership.settlements?.map((s) => (
              <div
                key={s.id}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-ink-900 tabular-nums">
                      {formatINR(s.amount_paise)}
                    </span>
                    <Badge tone="neutral">{enumLabel(t, 'paymentMode', s.mode)}</Badge>
                    <Badge tone={s.settlement_status === 'attested' ? 'success' : 'warning'}>
                      {enumLabel(t, 'settlementStatus', s.settlement_status)}
                    </Badge>
                  </div>
                  <div className="text-caption text-ink-500">
                    {formatDate(s.settled_at)}
                    {s.note ? ` • ${s.note}` : ''}
                    {s.settlement_status === 'pending'
                      ? ` • ${t('statement.proposedAwaitingConfirmation')}`
                      : ` • Rem: ${formatINR(Math.abs(s.balance_after_paise))}`}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<FileDown className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => void handleDownloadReceiptPdf(s.id)}
                  >
                    {t('statement.receiptPdfBtn')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Printer className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => handlePrintReceipt(s.id)}
                  >
                    {t('statement.receiptPrintBtn')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {(partnerAdvances?.items?.length ?? 0) > 0 ? (
        <SectionCard
          title={t('ledger.partnerAdvancesTitle')}
          action={
            <span className="text-sm font-bold text-amber-600 tabular-nums">
              {t('ledger.advanceOutstanding')}: {formatINR(advanceOutstandingPaise)}
            </span>
          }
        >
          <div className="divide-y divide-sand-200">
            {partnerAdvances?.items.map((adv) => (
              <div
                key={adv.id}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge tone={adv.kind === 'advance' ? 'warning' : 'success'}>
                      {enumLabel(t, 'advanceKind', adv.kind)}
                    </Badge>
                    <Badge tone="neutral">{enumLabel(t, 'paymentMode', adv.mode)}</Badge>
                    {adv.status === 'reversed' ? (
                      <Badge tone="warning">{t('expensesPage.reversedBadge')}</Badge>
                    ) : null}
                    {adv.is_reversal ? (
                      <Badge tone="danger">{t('expensesPage.reversalEntryBadge')}</Badge>
                    ) : null}
                    {adv.note ? <span className="text-ink-900">{adv.note}</span> : null}
                  </div>
                  <div className="text-caption text-ink-500">
                    {formatDate(adv.advance_date)}
                    {adv.reversal_reason ? ` • ${adv.reversal_reason}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-bold tabular-nums ${
                      adv.amount_paise < 0 ? 'text-red-600' : 'text-ink-900'
                    }`}
                  >
                    {formatINR(adv.amount_paise)}
                  </span>
                  {canWrite && !isClosed && adv.status === 'posted' && !adv.is_reversal ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<RotateCcw className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />}
                      onClick={() =>
                        void reversePartnerAdvance
                          .mutateAsync({ advanceId: adv.id, reason: 'Advance reversed' })
                          .then(() => notify.success(t('expensesPage.reversedMsg')))
                      }
                    >
                      {t('expensesPage.reverseAction')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {statement.lines.length === 0 ? (
        <SectionCard title={statement.partnership.partner_name}>
          <EmptyState
            icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
            title={t('ledger.emptyTitle')}
            hint={t('ledger.emptyHint')}
          />
        </SectionCard>
      ) : (
        <>
          <div className="hidden md:block">
            <Table
              columns={columns}
              rows={statement.lines}
              rowKey={(row) => row.id}
            />
          </div>

          <div className="md:hidden space-y-2">
            {statement.lines.map((row) => (
              <ListCard
                key={row.id}
                title={row.narration}
                subtitle={formatDate(row.entry_date)}
                value={formatINR(row.running_balance_paise)}
                badge={
                  row.is_reversal ? (
                    <Badge tone="warning">{t('ledger.reversalBadge')}</Badge>
                  ) : row.credit_paise > 0 ? (
                    <Badge tone="success">+{formatINR(row.credit_paise)}</Badge>
                  ) : (
                    <Badge tone="neutral">-{formatINR(row.debit_paise)}</Badge>
                  )
                }
              />
            ))}
          </div>
        </>
      )}

      {/* Advance / Repayment Modal */}
      <Modal
        open={advanceOpen}
        onClose={() => setAdvanceOpen(false)}
        title={t('ledger.recordAdvanceAction')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAdvanceOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={recordPartnerAdvance.isPending}
              onClick={() => void handleSaveAdvance()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label={t('ledger.advanceTypeLabel')}
            value={advKind}
            onChange={(e) => setAdvKind(e.target.value as 'advance' | 'repayment')}
            options={[
              { value: 'advance', label: t('ledger.advanceKindAdvance') },
              { value: 'repayment', label: t('ledger.advanceKindRepayment') }
            ]}
          />
          <MoneyInput
            label={t('ledger.advanceAmountLabel')}
            valuePaise={advAmountPaise}
            onChangePaise={setAdvAmountPaise}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('ledger.settleModeLabel')}
              value={advMode}
              onChange={(e) => setAdvMode(e.target.value as 'cash' | 'upi' | 'bank')}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'bank', label: 'Bank' }
              ]}
            />
            <DateField
              label={t('ledger.advanceDateLabel')}
              value={advDate}
              onChange={setAdvDate}
            />
          </div>
          <div className="space-y-1.5">
            <Input
              label={t('ledger.advanceNoteLabel')}
              value={advNote}
              onChange={(e) => setAdvNote(e.target.value)}
            />
            <VoiceMicButton
              active={advanceOpen}
              testId="partner-advance-note-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setAdvNote(trimmed);
              }}
            />
          </div>
        </div>
      </Modal>

      {/* One-Time Opening Balance Modal */}
      <Modal
        open={openingOpen}
        onClose={() => setOpeningOpen(false)}
        title={t('ledger.openingBalanceTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpeningOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={setOpeningBalance.isPending}
              disabled={!openingAmountPaise || openingAmountPaise <= 0 || !openingNote.trim()}
              onClick={() => void handleSaveOpening()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label={t('ledger.advanceTypeLabel')}
            value={openingDir}
            onChange={(e) =>
              setOpeningDir(e.target.value as 'farmer_owes_partner' | 'partner_owes_farmer')
            }
            options={[
              { value: 'farmer_owes_partner', label: t('ledger.openingDirectionFarmerOwes') },
              { value: 'partner_owes_farmer', label: t('ledger.openingDirectionPartnerOwes') }
            ]}
          />
          <MoneyInput
            label={t('ledger.advanceAmountLabel')}
            valuePaise={openingAmountPaise}
            onChangePaise={setOpeningAmountPaise}
          />
          <DateField
            label={t('ledger.colDate')}
            value={openingDate}
            onChange={setOpeningDate}
          />
          <Input
            label={t('ledger.openingNoteLabel')}
            value={openingNote}
            onChange={(e) => setOpeningNote(e.target.value)}
            required
          />
        </div>
      </Modal>

      {/* Settle Modal */}
      <Modal
        open={settleOpen}
        onClose={() => {
          setSettleTypedAmount('');
          setSettleOpen(false);
        }}
        title={t('ledger.settleTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setSettleTypedAmount('');
                setSettleOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={settleMutation.isPending}
              disabled={settleExceedsBalance || settleMissingPositive || !settleAmountConfirmed}
              onClick={() => void handleSettleConfirm()}
            >
              {isPartialSettle ? t('ledger.settlePartialAction') : t('ledger.settleConfirmAction')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-brand-100 bg-brand-50 p-3 text-sm font-semibold text-brand-800">
            {settleDirectionText}
          </div>
          <MoneyInput
            label={t('ledger.settleAmountLabel')}
            valuePaise={settleAmountPaise}
            onChangePaise={settleAmountPaise => setSettleAmountPaise(settleAmountPaise)}
            hint={t('ledger.settleMaxHint', { max: formatINR(maxSettlePaise) })}
            error={
              settleExceedsBalance
                ? t('ledger.settleExceedsError', { max: formatINR(maxSettlePaise) })
                : undefined
            }
          />
          {isPartialSettle ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs font-medium text-amber-900">
              {t('ledger.remainingAfterSettle', { amount: formatINR(remainingAfterSettle) })}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('ledger.settleModeLabel')}
              value={settleMode}
              onChange={(e) => setSettleMode(e.target.value as 'cash' | 'upi' | 'bank')}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'bank', label: 'Bank' }
              ]}
            />
            <DateField
              label={t('ledger.settleDateLabel')}
              value={settleDate}
              onChange={setSettleDate}
            />
          </div>
          <div className="space-y-1.5">
            <Input
              label={t('ledger.settleNoteLabel')}
              value={settleNote}
              onChange={(e) => setSettleNote(e.target.value)}
            />
            <VoiceMicButton
              active={settleOpen}
              testId="partner-settle-note-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setSettleNote(trimmed);
              }}
            />
          </div>
          {typedSettlePaise > 0 ? (
            <Input
              label={t('ledger.settleTypeAmountLabel', { amount: expectedSettleRupees })}
              inputMode="numeric"
              value={settleTypedAmount}
              onChange={(e) => setSettleTypedAmount(e.target.value.replace(/[^\d]/g, ''))}
              placeholder={expectedSettleRupees}
              className="tabular-nums font-semibold"
            />
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

export function CycleLedgerTab({ cycleId, isSettled }: CycleLedgerTabProps) {
  const { t } = useTranslation();
  const {
    data: ledgers,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt
  } = useCycleLedgers(cycleId);

  if (isLoading || (!ledgers && isFetching)) {
    return <Card className="h-48 animate-pulse bg-sand-100" />;
  }

  if (!ledgers || ledgers.length === 0) {
    return (
      <SectionCard title={t('cycleDetail.tabs.ledger')}>
        <EmptyState
          icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
          title={t('ledger.emptyTitle')}
          hint={t('ledger.emptyHint')}
        />
      </SectionCard>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <UpdatingBadge
          isFetching={isFetching}
          isPaused={isPaused}
          isFetchedAfterMount={isFetchedAfterMount}
          isError={isError}
          dataUpdatedAt={dataUpdatedAt}
        />
      </div>
      {ledgers.map((statement) => (
        <PartnershipLedgerView
          key={statement.partnership.id}
          statement={statement}
          cycleId={cycleId}
          isSettled={isSettled}
        />
      ))}
    </div>
  );
}
