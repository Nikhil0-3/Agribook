import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePartnershipLedger } from '../api/expensesAndLedger';
import { usePartnerMineOverview } from '../api/requests';
import { PartnerStatementActions } from '../components/domain/PartnerStatementActions';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Select,
  Table,
  UpdatingBadge,
  type TableColumn
} from '../components/ui';
import { formatDate } from '../lib/format';
import { formatINR } from '../lib/money';

export default function PartnerStatementList() {
  const { t } = useTranslation();
  const {
    data: overview,
    isLoading,
    isFetching: overviewFetching,
    isPaused: overviewPaused,
    isFetchedAfterMount: overviewFetched,
    isError: overviewError,
    dataUpdatedAt: overviewUpdatedAt
  } = usePartnerMineOverview(true);
  const [selectedPartnershipId, setSelectedPartnershipId] = useState('');

  useEffect(() => {
    if (!selectedPartnershipId && overview?.partnerships?.length) {
      setSelectedPartnershipId(overview.partnerships[0].id);
    }
  }, [overview, selectedPartnershipId]);

  const {
    data: statement,
    isLoading: statementLoading,
    isFetching: statementFetching,
    isPaused: statementPaused,
    isFetchedAfterMount: statementFetched,
    isError: statementError,
    dataUpdatedAt: statementUpdatedAt
  } = usePartnershipLedger(selectedPartnershipId || undefined);

  const columns = useMemo<
    TableColumn<NonNullable<typeof statement>['lines'][number]>[]
  >(
    () => [
      {
        key: 'entry_date',
        header: t('ledger.colDate'),
        render: (row) => formatDate(row.entry_date)
      },
      {
        key: 'narration',
        header: t('ledger.colDescription'),
        render: (row) => row.narration
      },
      {
        key: 'credit_paise',
        header: t('ledger.colCredit'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums text-brand-700">
            {row.credit_paise > 0 ? formatINR(row.credit_paise) : '—'}
          </span>
        )
      },
      {
        key: 'debit_paise',
        header: t('ledger.colDebit'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums text-red-600">
            {row.debit_paise > 0 ? formatINR(row.debit_paise) : '—'}
          </span>
        )
      },
      {
        key: 'running_balance_paise',
        header: t('ledger.colBalance'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums font-semibold">
            {formatINR(row.running_balance_paise)}
          </span>
        )
      }
    ],
    [t]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('partnerApp.nav.statement')}
        subtitle={t('partnerApp.statementSubtitle')}
        action={
          statement ? (
            <Button
              variant="secondary"
              leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              {t('statement.printBtn')}
            </Button>
          ) : null
        }
      />

      {isLoading || (!overview && overviewFetching) ? (
        <Card className="h-48 animate-pulse bg-sand-100" />
      ) : !overview || overview.partnerships.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
          title={t('partnerApp.noCyclesTitle')}
          hint={t('partnerApp.noCyclesHint')}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
            <Card className="p-4 max-w-md flex-1">
              <Select
                label={t('partnerApp.selectCycleLabel')}
                value={selectedPartnershipId}
                onChange={(e) => setSelectedPartnershipId(e.target.value)}
                options={overview.partnerships.map((p) => ({
                  value: p.id,
                  label: `${p.crop_name ?? t('cycles.title')}${p.season_label ? ` • ${p.season_label}` : ''} (${p.revenue_share_pct}%)`
                }))}
              />
            </Card>
            <UpdatingBadge
              isFetching={overviewFetching || statementFetching}
              isPaused={overviewPaused || statementPaused}
              isFetchedAfterMount={overviewFetched && statementFetched}
              isError={overviewError || statementError}
              dataUpdatedAt={statementUpdatedAt || overviewUpdatedAt}
            />
          </div>

          {statementLoading || (!statement && statementFetching) ? (
            <Card className="h-64 animate-pulse bg-sand-100" />
          ) : statement ? (
            <Card className="space-y-4">
              <div
                className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b pb-3 rounded-lg p-3 ${
                  statement.balance_paise < 0
                    ? 'border-clay/30 bg-clay-50'
                    : 'border-sand-200'
                }`}
              >
                <div>
                  <div className="text-base font-semibold text-ink-900">
                    {statement.cycle?.crop_name ?? '—'}
                  </div>
                  <div
                    className={`text-sm font-medium ${
                      statement.balance_paise < 0 ? 'text-clay' : 'text-ink-500'
                    }`}
                  >
                    {statement.summary_sentence}
                  </div>
                  {(statement.advance_outstanding_paise ?? 0) > 0 ? (
                    <div className="text-xs font-medium text-amber-600 tabular-nums mt-0.5">
                      {t('ledger.advanceOutstanding')}:{' '}
                      {formatINR(statement.advance_outstanding_paise ?? 0)}
                    </div>
                  ) : null}
                </div>
                <Badge tone="info">
                  {t('partnerApp.shareBadge', {
                    pct: statement.partnership.revenue_share_pct
                  })}
                </Badge>
              </div>

              {statement.lines.length === 0 ? (
                <EmptyState
                  icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
                  title={t('ledger.emptyTitle')}
                  hint={t('ledger.emptyHint')}
                />
              ) : (
                <Table
                  columns={columns}
                  rows={statement.lines}
                  rowKey={(row) => row.id}
                />
              )}

              <PartnerStatementActions statement={statement} />
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
