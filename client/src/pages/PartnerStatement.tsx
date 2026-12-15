import React from 'react';
import { ArrowLeft, FileDown, Printer } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePartnershipLedger } from '../api/expensesAndLedger';
import {
  buildPdfLabelsDict,
  fetchReportPrintHtml,
  fetchSettlementReceiptHtml,
  fetchSettlementReceiptPdfBlob
} from '../api/reports';
import { PartnerStatementActions } from '../components/domain/PartnerStatementActions';
import { Badge, Button, Card, UpdatingBadge, notify } from '../components/ui';
import { formatDate, formatPercent, getActiveLanguage } from '../lib/format';
import { formatINR } from '../lib/money';
import { enumLabel } from '../lib/enums';
import { openAndPrintAsyncHtml } from '../lib/printHtml';
import { useSeasonFilter } from '../lib/season';

export default function PartnerStatement() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();

  const {
    data: statement,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt
  } = usePartnershipLedger(id);

  if (isLoading || (!statement && isFetching)) {
    return <Card className="h-64 animate-pulse bg-sand-100" />;
  }

  if ((isError && !statement) || !statement) {
    return (
      <Card className="py-10 text-center space-y-3">
        <p className="text-sm text-red-600">{t('plots.loadError')}</p>
        <Button variant="secondary" onClick={() => navigate(withSeason('/plots'))}>
          {t('plots.backToPlots')}
        </Button>
      </Card>
    );
  }

  const { partnership, cycle, farm, lines } = statement;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" aria-hidden="true" />}
          onClick={() => navigate(withSeason(`/cycles/${partnership.cycle_id}`))}
        >
          {t('statement.backToCycle')}
        </Button>

          <div className="flex flex-wrap items-center gap-2">
            {(partnership.settled_at || (partnership.settlements?.length ?? 0) > 0) ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => {
                    void fetchSettlementReceiptPdfBlob(partnership.id, {
                      lang: 'en',
                      download: true
                    })
                      .then((blob) => {
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `settlement-receipt-${partnership.id}.pdf`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        URL.revokeObjectURL(url);
                      })
                      .catch((err) =>
                        notify.error(err instanceof Error ? err.message : t('plots.loadError'))
                      );
                  }}
                >
                  {t('statement.receiptPdfBtn')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => {
                    void openAndPrintAsyncHtml(
                      () =>
                        fetchSettlementReceiptHtml(partnership.id, {
                          lang: getActiveLanguage(i18n.language)
                        }),
                      { loadingMessage: t('reportsPage.generatingPreview') }
                    ).catch((err) =>
                      notify.error(err instanceof Error ? err.message : t('plots.loadError'))
                    );
                  }}
                >
                  {t('statement.receiptPrintBtn')}
                </Button>
              </>
            ) : null}

            <Button
              variant="primary"
              leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                const activeLang = getActiveLanguage(i18n.language);
                if (activeLang === 'mr' || activeLang === 'hi') {
                  void openAndPrintAsyncHtml(
                    () =>
                      fetchReportPrintHtml(`/reports/partner/${partnership.id}/print`, {
                        lang: activeLang,
                        labels: buildPdfLabelsDict(t)
                      }),
                    { loadingMessage: t('reportsPage.generatingPreview') }
                  ).catch(() => window.print());
                  return;
                }
                window.print();
              }}
            >
              {t('statement.printBtn')}
            </Button>
          </div>
      </div>

      <Card className="space-y-6 print:border-0 print:shadow-none print:p-0">
        <div className="border-b border-sand-200 pb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-display-md font-bold text-ink-900">{t('statement.title')}</h1>
            <p className="text-sm text-ink-500">
              {farm?.name}
              {farm?.village ? ` • ${farm.village}` : ''}
              {farm?.district ? `, ${farm.district}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <UpdatingBadge
              isFetching={isFetching}
              isPaused={isPaused}
              isFetchedAfterMount={isFetchedAfterMount}
              isError={isError}
              dataUpdatedAt={dataUpdatedAt}
            />
            <Badge tone={partnership.status === 'closed' ? 'neutral' : 'success'}>
              {enumLabel(t, 'partnershipStatus', partnership.status)}
            </Badge>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-caption text-ink-500">{t('statement.partnerLabel')}</div>
            <div className="font-semibold text-ink-900">{partnership.partner_name}</div>
            {partnership.partner_phone ? (
              <div className="text-caption text-ink-500">{partnership.partner_phone}</div>
            ) : null}
          </div>
          <div>
            <div className="text-caption text-ink-500">{t('statement.cropLabel')}</div>
            <div className="font-semibold text-ink-900">{cycle?.crop_name ?? '—'}</div>
            {cycle?.season_label ? (
              <div className="text-caption text-ink-500">{cycle.season_label}</div>
            ) : null}
          </div>
          <div>
            <div className="text-caption text-ink-500">{t('statement.shareLabel')}</div>
            <div className="font-semibold text-ink-900 tabular-nums">
              {formatPercent(partnership.revenue_share_pct, 0)}
            </div>
          </div>
          <div>
            <div className="text-caption text-ink-500">{t('ledger.netBalance')}</div>
            <div
              className={`font-bold tabular-nums ${
                statement.balance_paise < 0 ? 'text-clay' : 'text-ink-900'
              }`}
            >
              {formatINR(statement.balance_paise)}
            </div>
            {(statement.advance_outstanding_paise ?? 0) > 0 ? (
              <div className="text-caption text-amber-600 tabular-nums mt-0.5">
                {t('ledger.advanceOutstanding')}: {formatINR(statement.advance_outstanding_paise ?? 0)}
              </div>
            ) : null}
          </div>
        </div>

        <div className="sm:hidden space-y-2.5">
          {lines.map((row) => (
            <Card key={row.id} padding="md" className="space-y-1.5 text-sm">
              <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-sand-200">
                <span className="font-semibold text-ink-900 break-words">{row.narration}</span>
                <span className="text-xs text-ink-500 tabular-nums shrink-0">
                  {formatDate(row.entry_date)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">{t('ledger.colDebit')}</span>
                <span className="tabular-nums">{row.debit_paise > 0 ? formatINR(row.debit_paise) : '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">{t('ledger.colCredit')}</span>
                <span className="tabular-nums">{row.credit_paise > 0 ? formatINR(row.credit_paise) : '—'}</span>
              </div>
              <div className="flex justify-between gap-2 font-semibold">
                <span className="text-ink-700">{t('ledger.colBalance')}</span>
                <span className="tabular-nums text-ink-900">{formatINR(row.running_balance_paise)}</span>
              </div>
            </Card>
          ))}
          <Card padding="md" className="bg-sand-50 space-y-1 text-sm font-semibold">
            <div className="flex justify-between"><span>{t('statement.totalLabel')}</span><span className="tabular-nums">{formatINR(statement.balance_paise)}</span></div>
            <div className="flex justify-between text-xs text-ink-600"><span>{t('ledger.colDebit')} / {t('ledger.colCredit')}</span><span className="tabular-nums">{formatINR(statement.total_debit_paise)} / {formatINR(statement.total_credit_paise)}</span></div>
          </Card>
        </div>

        <div className="hidden sm:block overflow-x-auto border border-sand-200 rounded-card">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                <th className="py-2.5 px-3">{t('ledger.colDate')}</th>
                <th className="py-2.5 px-3">{t('ledger.colDescription')}</th>
                <th className="py-2.5 px-3 text-right">{t('ledger.colDebit')}</th>
                <th className="py-2.5 px-3 text-right">{t('ledger.colCredit')}</th>
                <th className="py-2.5 px-3 text-right">{t('ledger.colBalance')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-200">
              {lines.map((row) => (
                <tr key={row.id}>
                  <td className="py-2.5 px-3 tabular-nums whitespace-nowrap text-ink-700">
                    {formatDate(row.entry_date)}
                  </td>
                  <td className="py-2.5 px-3 text-ink-900">{row.narration}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                    {row.debit_paise > 0 ? formatINR(row.debit_paise) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-ink-900">
                    {row.credit_paise > 0 ? formatINR(row.credit_paise) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-ink-900">
                    {formatINR(row.running_balance_paise)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-sand-50 border-t border-sand-200 font-semibold text-ink-900">
                <td className="py-2.5 px-3" colSpan={2}>
                  {t('statement.totalLabel')}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatINR(statement.total_debit_paise)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatINR(statement.total_credit_paise)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatINR(statement.balance_paise)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div
          className={`rounded-card border p-4 space-y-4 ${
            statement.balance_paise < 0
              ? 'border-clay/30 bg-clay-50'
              : 'border-sand-200 bg-sand-50'
          }`}
        >
          <div className="space-y-1">
            <div className="text-caption uppercase tracking-wide text-ink-500">
              {t('statement.closingSectionTitle')}
            </div>
            <div
              className={`text-lg font-bold ${
                statement.balance_paise < 0 ? 'text-clay' : 'text-ink-900'
              }`}
            >
              {statement.summary_sentence}
            </div>
            {partnership.settled_at ? (
              <div className="text-sm text-ink-700">
                {t('statement.settledOn')}:{' '}
                {formatDate(partnership.settled_at)} •{' '}
                {t('statement.settledAmount')}: {formatINR(partnership.settled_paise)}
                {partnership.settlement_note ? ` (${partnership.settlement_note})` : ''}
              </div>
            ) : null}
            {partnership.settlement_status === 'pending'
              ? (() => {
                  const pendingEntry = partnership.settlements?.find(
                    (s) => s.settlement_status === 'pending'
                  );
                  if (!pendingEntry) return null;
                  return (
                    <div className="text-sm font-medium text-amber-800">
                      {t('statement.proposedSettlementNotice', {
                        amount: formatINR(pendingEntry.amount_paise),
                        date: formatDate(
                          partnership.settlement_proposed_at ?? pendingEntry.settled_at
                        )
                      })}
                    </div>
                  );
                })()
              : null}
          </div>

          <div className="grid grid-cols-2 gap-8 pt-10 text-sm text-ink-700">
            <div className="border-t border-ink-300 pt-2">{t('statement.farmerSignature')}</div>
            <div className="border-t border-ink-300 pt-2">{t('statement.partnerSignature')}</div>
          </div>
        </div>

        <PartnerStatementActions statement={statement} />
      </Card>
    </div>
  );
}
