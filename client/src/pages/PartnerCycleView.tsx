import React, { useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, Plus, ReceiptIndianRupee, TrendingUp } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { pickLocalizedName } from '../lib/localizedNames';
import { useCycleLedgers, useExpenses } from '../api/expensesAndLedger';
import { useCycleDetail } from '../api/plotsAndCycles';
import { useSales } from '../api/salesAndReceivables';
import { ExpenseEntrySheet } from '../components/domain/ExpenseEntrySheet';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionCard,
  StatCard,
  Table,
  Tabs,
  UpdatingBadge,
  type TabItem,
  type TableColumn
} from '../components/ui';
import { formatDate, formatNumber } from '../lib/format';
import { formatINR } from '../lib/money';
import { enumLabel } from '../lib/enums';
import { useAuthStore } from '../stores/authStore';

export default function PartnerCycleView() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const [activeTab, setActiveTab] = useState<'expenses' | 'sales' | 'ledger'>('expenses');
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);

  const {
    data: cycle,
    isLoading,
    isFetching: cycleFetching,
    isPaused: cyclePaused,
    isFetchedAfterMount: cycleFetched,
    isError,
    dataUpdatedAt: cycleUpdatedAt,
    refetch
  } = useCycleDetail(id);
  const { data: expenses, isLoading: expensesLoading } = useExpenses({ cycle_id: id });
  const { data: sales, isLoading: salesLoading } = useSales({ cycle_id: id });
  const {
    data: ledgers,
    isLoading: ledgerLoading,
    isFetching: ledgerFetching,
    isPaused: ledgerPaused,
    isFetchedAfterMount: ledgerFetched,
    isError: ledgerError,
    dataUpdatedAt: ledgerUpdatedAt
  } = useCycleLedgers(id, Boolean(id));

  const myLedger = useMemo(() => {
    if (!ledgers || ledgers.length === 0) return null;
    return ledgers.find((l) => l.partnership.partner_user_id === user?.id) ?? ledgers[0];
  }, [ledgers, user?.id]);

  const sharePct = myLedger?.partnership.revenue_share_pct ?? 50;
  const isSettled = cycle?.status === 'settled';

  const tabs: TabItem[] = [
    { value: 'expenses', label: t('cycleDetail.tabs.expenses'), count: expenses?.length ?? 0 },
    { value: 'sales', label: t('cycleDetail.tabs.sales'), count: sales?.length ?? 0 },
    { value: 'ledger', label: t('cycleDetail.tabs.ledger') }
  ];

  const ledgerColumns = useMemo<
    TableColumn<NonNullable<typeof myLedger>['lines'][number]>[]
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
        render: (row) => (
          <div>
            <div className="text-sm font-medium text-ink-900">{row.narration}</div>
            <div className="text-caption text-ink-500">{row.type.replace(/_/g, ' ')}</div>
          </div>
        )
      },
      {
        key: 'credit_paise',
        header: t('ledger.colCredit'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums text-brand-700 font-medium">
            {row.credit_paise > 0 ? formatINR(row.credit_paise) : '—'}
          </span>
        )
      },
      {
        key: 'debit_paise',
        header: t('ledger.colDebit'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums text-red-600 font-medium">
            {row.debit_paise > 0 ? formatINR(row.debit_paise) : '—'}
          </span>
        )
      },
      {
        key: 'running_balance_paise',
        header: t('ledger.colBalance'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums font-semibold text-ink-900">
            {formatINR(row.running_balance_paise)}
          </span>
        )
      }
    ],
    [t]
  );

  if (isLoading || (!cycle && cycleFetching)) {
    return (
      <div className="space-y-4">
        <Card className="h-24 animate-pulse bg-sand-100" />
        <Card className="h-64 animate-pulse bg-sand-100" />
      </div>
    );
  }

  if (isError || !cycle) {
    return (
      <Card className="py-10 text-center space-y-3">
        <p className="text-sm text-red-600">{t('plots.loadError')}</p>
        <div className="flex justify-center gap-2">
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
          <Button variant="ghost" onClick={() => navigate('/partner')}>
            {t('partnerApp.backToMyCycles')}
          </Button>
        </div>
      </Card>
    );
  }

  const displayCrop = pickLocalizedName(cycle.crop_names, i18n.language, cycle.crop_name);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link
          to="/partner"
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-brand-700"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{t('partnerApp.backToMyCycles')}</span>
        </Link>
      </div>

      <PageHeader
        title={`${displayCrop}${cycle.variety ? ` (${cycle.variety})` : ''}`}
        subtitle={[
          cycle.plot_name,
          `${cycle.area} ${enumLabel(t, 'areaUnit', cycle.plot_area_unit ?? 'guntha')}`,
          cycle.season_label
        ]
          .filter(Boolean)
          .join(' • ')}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <UpdatingBadge
              isFetching={cycleFetching || ledgerFetching}
              isPaused={cyclePaused || ledgerPaused}
              isFetchedAfterMount={cycleFetched && ledgerFetched}
              isError={isError || ledgerError}
              dataUpdatedAt={ledgerUpdatedAt || cycleUpdatedAt}
            />
            <Badge tone="info">{t('partnerApp.shareBadge', { pct: sharePct })}</Badge>
            <Badge tone={cycle.status === 'settled' ? 'neutral' : 'success'}>
              {enumLabel(t, 'cycleStatus', cycle.status)}
            </Badge>
            {!isSettled ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setExpenseSheetOpen(true)}
              >
                {t('partnerApp.submitExpenseBtn')}
              </Button>
            ) : null}
          </div>
        }
      />

      {myLedger ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label={t('cycleDetail.kpiExpense')}
            value={formatINR(cycle.summary.total_expense_paise)}
            tone="warning"
            icon={<ReceiptIndianRupee className="w-4 h-4" aria-hidden="true" />}
          />
          <StatCard
            label={t('cycleDetail.kpiRevenue')}
            value={formatINR(cycle.summary.total_revenue_paise)}
            tone="success"
            icon={<TrendingUp className="w-4 h-4" aria-hidden="true" />}
          />
          <StatCard
            label={t('ledger.netBalance')}
            value={formatINR(Math.abs(myLedger.balance_paise))}
            delta={
              myLedger.balance_paise > 0
                ? t('partnerApp.cycleFarmerPays')
                : myLedger.balance_paise < 0
                  ? t('partnerApp.cycleYouPay')
                  : t('partnerApp.settledBalance')
            }
            tone={myLedger.balance_paise >= 0 ? 'success' : 'warning'}
            icon={<BookOpen className="w-4 h-4" aria-hidden="true" />}
          />
          <StatCard
            label={t('statement.shareLabel')}
            value={`${myLedger.partnership.revenue_share_pct}%`}
            tone="info"
          />
        </div>
      ) : null}

      <Tabs
        items={tabs}
        value={activeTab}
        onChange={(v) => setActiveTab(v as 'expenses' | 'sales' | 'ledger')}
        ariaLabel={displayCrop}
      />

      {activeTab === 'expenses' ? (
        <SectionCard
          title={t('cycleDetail.tabs.expenses')}
          action={
            !isSettled ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setExpenseSheetOpen(true)}
              >
                {t('partnerApp.submitExpenseBtn')}
              </Button>
            ) : null
          }
        >
          {expensesLoading ? (
            <Card className="h-40 animate-pulse bg-sand-100" />
          ) : !expenses || expenses.length === 0 ? (
            <EmptyState
              icon={<ReceiptIndianRupee className="w-6 h-6" aria-hidden="true" />}
              title={t('expensesPage.emptyTitle')}
              hint={t('partnerApp.expensesEmptyHint')}
            />
          ) : (
            <div className="space-y-3">
              {expenses.map((exp) => {
                const partnerAlloc = exp.allocations.find((a) => a.party_type === 'partner');
                const paidByPartner = exp.paid_by_user_id === user?.id;
                const catLabel = pickLocalizedName(
                  exp.category_names,
                  i18n.language,
                  exp.category_name || t('expensesPage.categoryLabel')
                );

                return (
                  <Card key={exp.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-ink-900">{catLabel}</span>
                        <Badge tone={paidByPartner ? 'info' : 'neutral'}>
                          {paidByPartner
                            ? t('partnerApp.paidByYou')
                            : t('partnerApp.paidByName', {
                                name: exp.payer_name ?? t('expensesPage.farmerOption')
                              })}
                        </Badge>
                        {partnerAlloc ? (
                          <Badge tone="warning">
                            {t('partnerApp.yourShareBadge', {
                              pct: partnerAlloc.share_pct,
                              amount: formatINR(partnerAlloc.amount_paise)
                            })}
                          </Badge>
                        ) : null}
                      </div>
                      {exp.description ? (
                        <div className="text-sm text-ink-700">{exp.description}</div>
                      ) : null}
                      <div className="text-caption text-ink-500">
                        {formatDate(exp.expense_date)}
                        {exp.bill_no ? ` • ${exp.bill_no}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-bold text-ink-900 tabular-nums">
                        {formatINR(exp.amount_paise)}
                      </div>
                      <div className="text-caption text-ink-500">
                        {enumLabel(t, 'paymentMode', exp.paid_from)}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </SectionCard>
      ) : null}

      {activeTab === 'sales' ? (
        <SectionCard title={t('cycleDetail.tabs.sales')}>
          {salesLoading ? (
            <Card className="h-40 animate-pulse bg-sand-100" />
          ) : !sales || sales.length === 0 ? (
            <EmptyState
              icon={<TrendingUp className="w-6 h-6" aria-hidden="true" />}
              title={t('salesPage.emptyTitle')}
              hint={t('partnerApp.salesEmptyHint')}
            />
          ) : (
            <div className="space-y-3">
              {sales.map((sale) => {
                const partnerShare = Math.floor((sale.net_paise * sharePct) / 100);
                return (
                  <Card key={sale.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-ink-900">
                          {sale.buyer_name || sale.buyer_type}
                        </span>
                        <Badge tone={sale.payment_status === 'paid' ? 'success' : 'warning'}>
                          {enumLabel(t, 'paymentStatus', sale.payment_status)}
                        </Badge>
                        <Badge tone="info">
                          {t('partnerApp.yourShareBadge', {
                            pct: sharePct,
                            amount: formatINR(partnerShare)
                          })}
                        </Badge>
                      </div>
                      <div className="text-caption text-ink-500">
                        {formatDate(sale.sale_date)} • {formatNumber(sale.quantity)}{' '}
                        {sale.unit} @ {formatINR(sale.rate_paise)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-bold text-ink-900 tabular-nums">
                        {formatINR(sale.net_paise)}
                      </div>
                      {sale.deductions_total_paise > 0 ? (
                        <div className="text-caption text-ink-500 tabular-nums">
                          {t('salesPage.totalDeductions')}: {formatINR(sale.deductions_total_paise)}
                        </div>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </SectionCard>
      ) : null}

      {activeTab === 'ledger' ? (
        <SectionCard
          title={t('cycleDetail.tabs.ledger')}
          action={
            myLedger ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(`/partnerships/${myLedger.partnership.id}/statement`)}
              >
                {t('ledger.printStatement')}
              </Button>
            ) : null
          }
        >
          {ledgerLoading ? (
            <Card className="h-40 animate-pulse bg-sand-100" />
          ) : !myLedger || myLedger.lines.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
              title={t('ledger.emptyTitle')}
              hint={t('ledger.emptyHint')}
            />
          ) : (
            <Table
              columns={ledgerColumns}
              rows={myLedger.lines}
              rowKey={(row) => row.id}
            />
          )}
        </SectionCard>
      ) : null}

      <ExpenseEntrySheet
        open={expenseSheetOpen}
        onClose={() => setExpenseSheetOpen(false)}
        lockedCycleId={cycle.id}
        lockedCycleHasPartnership={cycle.has_partnership}
      />
    </div>
  );
}
