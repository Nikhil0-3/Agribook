import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Plus, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useCycleLedgers,
  useRecordManualLedger,
  useSettlePartnershipLedger,
  type PartnerStatementData
} from '../../api/expensesAndLedger';
import { useCapability } from '../../hooks/useCapability';
import { formatINR } from '../../lib/money';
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
  const { t } = useTranslation();
  const { withSeason } = useSeasonFilter();
  const canWrite = useCapability('partnership.write');
  const canSettle = useCapability('partnership.settle');

  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [advType, setAdvType] = useState<'cash_advance' | 'capital_in'>('cash_advance');
  const [advAmountPaise, setAdvAmountPaise] = useState<number | null>(null);
  const [advDate, setAdvDate] = useState(todayYmd);
  const [advNote, setAdvNote] = useState('');

  const [settleOpen, setSettleOpen] = useState(false);
  const [settleAmountPaise, setSettleAmountPaise] = useState<number | null>(
    Math.abs(statement.balance_paise)
  );
  const [settleMode, setSettleMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [settleDate, setSettleDate] = useState(todayYmd);
  const [settleNote, setSettleNote] = useState('');

  const recordManual = useRecordManualLedger(statement.partnership.id, cycleId);
  const settleMutation = useSettlePartnershipLedger(statement.partnership.id, cycleId);

  const isClosed = statement.partnership.status === 'closed' || isSettled;
  const maxSettlePaise = Math.abs(statement.balance_paise);
  const typedSettlePaise = settleAmountPaise ?? 0;
  const settleExceedsBalance = typedSettlePaise > maxSettlePaise;
  const settleMissingPositive = maxSettlePaise > 0 && typedSettlePaise <= 0;
  const isPartialSettle =
    !settleExceedsBalance && typedSettlePaise > 0 && typedSettlePaise < maxSettlePaise;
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
      await recordManual.mutateAsync({
        type: advType,
        amount_paise: advAmountPaise,
        entry_date: advDate,
        narration: advNote.trim()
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
          {new Date(row.entry_date).toLocaleDateString('en-IN')}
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
        ? ('danger' as const)
        : ('neutral' as const);

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            <div className="text-caption uppercase tracking-wide text-ink-500">
              {statement.partnership.partner_name} • {statement.partnership.revenue_share_pct}%
            </div>
            <h3 className="text-display-md font-bold text-ink-900 tabular-nums">
              {statement.summary_sentence}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isClosed && canWrite ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setAdvanceOpen(true)}
              >
                {t('ledger.recordAdvance')}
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
        </div>
      </Card>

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
                subtitle={new Date(row.entry_date).toLocaleDateString('en-IN')}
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

      {/* Advance / Cash Entry Modal */}
      <Modal
        open={advanceOpen}
        onClose={() => setAdvanceOpen(false)}
        title={t('ledger.advanceModalTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAdvanceOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={recordManual.isPending}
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
            value={advType}
            onChange={(e) => setAdvType(e.target.value as 'cash_advance' | 'capital_in')}
            options={[
              { value: 'cash_advance', label: t('ledger.typeCashAdvance') },
              { value: 'capital_in', label: t('ledger.typeCapitalIn') }
            ]}
          />
          <MoneyInput
            label={t('ledger.advanceAmountLabel')}
            valuePaise={advAmountPaise}
            onChangePaise={setAdvAmountPaise}
          />
          <DateField
            label={t('ledger.advanceDateLabel')}
            value={advDate}
            onChange={setAdvDate}
          />
          <Input
            label={t('ledger.advanceNoteLabel')}
            value={advNote}
            onChange={(e) => setAdvNote(e.target.value)}
          />
        </div>
      </Modal>

      {/* Settle Modal */}
      <Modal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        title={t('ledger.settleTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSettleOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={settleMutation.isPending}
              disabled={settleExceedsBalance || settleMissingPositive}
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
          <Input
            label={t('ledger.settleNoteLabel')}
            value={settleNote}
            onChange={(e) => setSettleNote(e.target.value)}
          />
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
