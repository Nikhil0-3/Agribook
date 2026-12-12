import React, { useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useWorkerLedger } from '../api/workersAndAttendance';
import { buildPdfLabelsDict, fetchReportPrintHtml } from '../api/reports';
import { Badge, Button, Card, DateField, UpdatingBadge } from '../components/ui';
import { formatDate, formatNumber, getActiveLanguage } from '../lib/format';
import { formatINR } from '../lib/money';
import { openAndPrintAsyncHtml } from '../lib/printHtml';
import { useSeasonFilter } from '../lib/season';

export default function WorkerStatement() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { withSeason } = useSeasonFilter();

  const [from, setFrom] = useState(() => searchParams.get('from') ?? '');
  const [to, setTo] = useState(() => searchParams.get('to') ?? '');

  const {
    data: ledger,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt
  } = useWorkerLedger(id, {
    from: from || undefined,
    to: to || undefined
  });

  if (isLoading || (!ledger && isFetching)) {
    return <Card className="h-64 animate-pulse bg-sand-100" />;
  }

  if (isError || !ledger) {
    return (
      <Card className="py-10 text-center space-y-3">
        <p className="text-sm text-red-600">{t('plots.loadError')}</p>
        <Button variant="secondary" onClick={() => navigate(withSeason('/workers'))}>
          {t('workersPage.title')}
        </Button>
      </Card>
    );
  }

  const { worker, farm, entries } = ledger;
  const isAdvance = ledger.balance_paise < 0;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" aria-hidden="true" />}
          onClick={() => navigate(withSeason(`/workers/${worker.id}`))}
        >
          {t('workerStatement.backToWorker')}
        </Button>

        <div className="flex flex-wrap items-end gap-2">
          <DateField
            label={t('workerStatement.fromDate')}
            value={from}
            onChange={setFrom}
          />
          <DateField label={t('workerStatement.toDate')} value={to} onChange={setTo} />
          <Button
            variant="primary"
            leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
            onClick={() => {
              const activeLang = getActiveLanguage(i18n.language);
              if (activeLang === 'mr' || activeLang === 'hi') {
                void openAndPrintAsyncHtml(
                  () =>
                    fetchReportPrintHtml(`/reports/worker/${worker.id}/print`, {
                      lang: activeLang,
                      from: from || undefined,
                      to: to || undefined,
                      labels: buildPdfLabelsDict(t)
                    }),
                  { loadingMessage: t('reportsPage.generatingPreview') }
                ).catch(() => window.print());
                return;
              }
              window.print();
            }}
          >
            {t('workerStatement.printBtn')}
          </Button>
        </div>
      </div>

      <Card className="space-y-6 print:border-0 print:shadow-none print:p-0">
        <div className="border-b border-sand-200 pb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-display-md font-bold text-ink-900">
              {t('workerStatement.title')}
            </h1>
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
            <Badge tone={isAdvance ? 'warning' : ledger.balance_paise > 0 ? 'success' : 'neutral'}>
              {isAdvance
                ? `${t('workerStatement.advanceOutstanding')}: ${formatINR(Math.abs(ledger.balance_paise))}`
                : `${t('workerStatement.closingBalance')}: ${formatINR(ledger.balance_paise)}`}
            </Badge>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-caption text-ink-500">{t('workersPage.name')}</div>
            <div className="font-semibold text-ink-900">{worker.name}</div>
            <div className="text-caption text-ink-500">{worker.phone}</div>
          </div>
          <div>
            <div className="text-caption text-ink-500">{t('workersPage.village')}</div>
            <div className="font-semibold text-ink-900">{worker.village || '—'}</div>
          </div>
          <div>
            <div className="text-caption text-ink-500">{t('workersPage.wagesEarned')}</div>
            <div className="font-semibold text-ink-900 tabular-nums">
              {formatINR(ledger.wages_earned_paise)}
            </div>
          </div>
          <div>
            <div className="text-caption text-ink-500">{t('workersPage.totalPaid')}</div>
            <div className="font-semibold text-ink-900 tabular-nums">
              {formatINR(ledger.payments_made_paise)}
            </div>
          </div>
        </div>

        <div className="sm:hidden space-y-2.5">
          {entries.map((row) => (
            <Card key={`${row.kind}-${row.id}`} padding="md" className="space-y-1.5 text-sm">
              <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-sand-200">
                <span className="font-semibold text-ink-900 break-words">{row.description}</span>
                <span className="text-xs text-ink-500 tabular-nums shrink-0">
                  {formatDate(row.date)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">{t('workerStatement.colEarned')}</span>
                <span className="tabular-nums text-brand-700">{row.earned_paise > 0 ? formatINR(row.earned_paise) : '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">{t('workerStatement.colPaid')}</span>
                <span className="tabular-nums">{row.paid_paise > 0 ? formatINR(row.paid_paise) : '—'}</span>
              </div>
              <div className="flex justify-between gap-2 font-semibold">
                <span className="text-ink-700">{t('workerStatement.colBalance')}</span>
                <span className="tabular-nums text-ink-900">{formatINR(row.running_balance_paise)}</span>
              </div>
            </Card>
          ))}
        </div>

        <div className="hidden sm:block overflow-x-auto border border-sand-200 rounded-card">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-sand-100 border-b border-sand-200 text-left text-caption font-semibold text-ink-700">
                <th className="py-2.5 px-3">{t('workerStatement.colDate')}</th>
                <th className="py-2.5 px-3">{t('workerStatement.colCrop')}</th>
                <th className="py-2.5 px-3 text-right">{t('workerStatement.colDays')}</th>
                <th className="py-2.5 px-3 text-right">{t('workerStatement.colRate')}</th>
                <th className="py-2.5 px-3 text-right">{t('workerStatement.colEarned')}</th>
                <th className="py-2.5 px-3 text-right">{t('workerStatement.colPaid')}</th>
                <th className="py-2.5 px-3 text-right">{t('workerStatement.colBalance')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-200">
              {entries.map((row) => (
                <tr key={`${row.kind}-${row.id}`}>
                  <td className="py-2.5 px-3 tabular-nums whitespace-nowrap text-ink-700">
                    {formatDate(row.date)}
                  </td>
                  <td className="py-2.5 px-3 text-ink-900">{row.description}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                    {row.kind === 'wage'
                      ? row.wage_type === 'hourly'
                        ? `${formatNumber(row.hours_worked ?? 0)}h`
                        : row.wage_type === 'piece'
                          ? formatNumber(row.pieces ?? 0)
                          : formatNumber(row.day_fraction ?? 1)
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                    {row.rate_paise ? formatINR(row.rate_paise) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-brand-700">
                    {row.earned_paise > 0 ? formatINR(row.earned_paise) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-ink-700">
                    {row.paid_paise > 0 ? formatINR(row.paid_paise) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-ink-900">
                    {formatINR(row.running_balance_paise)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-sand-50 border-t border-sand-200 font-semibold text-ink-900">
                <td className="py-2.5 px-3" colSpan={4}>
                  {t('workerStatement.closingBalance')}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatINR(ledger.wages_earned_paise)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatINR(ledger.payments_made_paise)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                  {formatINR(ledger.balance_paise)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="grid grid-cols-2 gap-8 pt-10 text-sm text-ink-700">
          <div className="border-t border-ink-300 pt-2">{t('workerStatement.farmerSig')}</div>
          <div className="border-t border-ink-300 pt-2">{t('workerStatement.workerSig')}</div>
        </div>
      </Card>
    </div>
  );
}
