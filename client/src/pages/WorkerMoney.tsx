import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, IndianRupee, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { currentMonthKey, useWorkerMonthData } from '../api/workerApp';
import { Badge, Button, Card, EmptyState, notify } from '../components/ui';
import { formatINR } from '../lib/money';
import { useAuthStore } from '../stores/authStore';

function shiftMonth(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthTitle(monthKey: string, locale: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1, 1);
  return d.toLocaleDateString(locale === 'mr' ? 'mr-IN' : 'en-IN', {
    month: 'long',
    year: 'numeric'
  });
}

function formatUpdatedTime(iso: string | null, locale: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(locale === 'mr' ? 'mr-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function WorkerMoney() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const [monthKey, setMonthKey] = useState(currentMonthKey);

  const { data, cachedAt, isLoading, isError, isOfflineFallback, refetch } =
    useWorkerMonthData(user?.id, monthKey);

  const ledger = data?.ledger ?? null;

  const monthEntries = useMemo(() => {
    if (!ledger?.entries) return [];
    return ledger.entries.filter((e) => e.date.slice(0, 7) === monthKey);
  }, [ledger?.entries, monthKey]);

  const paymentEntries = useMemo(
    () => monthEntries.filter((e) => e.kind === 'payment').reverse(),
    [monthEntries]
  );

  const monthEarnedPaise = useMemo(
    () => monthEntries.reduce((sum, e) => sum + e.earned_paise, 0),
    [monthEntries]
  );
  const monthPaidPaise = useMemo(
    () => monthEntries.reduce((sum, e) => sum + e.paid_paise, 0),
    [monthEntries]
  );

  const paymentTypeLabel = (type: string | null) => {
    if (type === 'advance') return t('workerApp.payTypeAdvance');
    if (type === 'bonus') return t('workerApp.payTypeBonus');
    if (type === 'deduction') return t('workerApp.payTypeDeduction');
    return t('workerApp.payTypeSettlement');
  };

  const formatPeriod = (from: string | null, to: string | null) => {
    const loc = i18n.language === 'mr' ? 'mr-IN' : 'en-IN';
    if (!from && !to) return '—';
    const f = from ? new Date(from).toLocaleDateString(loc, { day: 'numeric', month: 'short' }) : '';
    const tStr = to ? new Date(to).toLocaleDateString(loc, { day: 'numeric', month: 'short' }) : '';
    if (f && tStr) return `${f} – ${tStr}`;
    return f || tStr;
  };

  const handleShareStatement = async () => {
    const monthTitle = formatMonthTitle(monthKey, i18n.language);
    const lines = [
      `${user?.name ?? ''} — ${monthTitle}`,
      `${t('workerApp.earnedThisMonth')}: ${formatINR(monthEarnedPaise)}`,
      `${t('workerApp.paidThisMonth')}: ${formatINR(monthPaidPaise)}`,
      `${t('workerApp.closingBalanceLabel')}: ${
        (ledger?.balance_paise ?? 0) < 0
          ? t('workerApp.advanceTakenSentence', {
              amount: formatINR(Math.abs(ledger?.balance_paise ?? 0))
            })
          : formatINR(ledger?.balance_paise ?? 0)
      }`,
      '',
      ...paymentEntries.map(
        (p) =>
          `${new Date(p.date).toLocaleDateString('en-IN')} | ${paymentTypeLabel(p.payment_type)} | ${formatINR(p.paid_paise)} (${(p.mode ?? 'cash').toUpperCase()}) | ${t('workerApp.runningBalance')}: ${formatINR(p.running_balance_paise)}`
      )
    ];
    const text = lines.join('\n');

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${user?.name ?? ''} — ${monthTitle}`,
          text
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        notify.success(t('workerApp.statementCopiedMsg'));
        return;
      }
      window.print();
    } catch {
      window.print();
    }
  };

  return (
    <div className="space-y-5 text-[16px]">
      {/* Month Switcher + Share */}
      <Card className="p-3 flex items-center justify-between gap-2 print:hidden">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('workerApp.prevMonth')}
          onClick={() => setMonthKey((m) => shiftMonth(m, -1))}
          leftIcon={<ChevronLeft className="w-5 h-5" aria-hidden="true" />}
        />
        <h1 className="text-[18px] font-bold text-ink-900 text-center">
          {formatMonthTitle(monthKey, i18n.language)}
        </h1>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('workerApp.nextMonth')}
          onClick={() => setMonthKey((m) => shiftMonth(m, 1))}
          rightIcon={<ChevronRight className="w-5 h-5" aria-hidden="true" />}
        />
      </Card>

      {isLoading ? (
        <Card className="h-64 animate-pulse bg-sand-100" />
      ) : isError ? (
        <Card className="p-6 text-center space-y-3">
          <p className="text-[16px] text-ink-700">{t('workerApp.offlineNoCache')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : (
        <>
          <Card className="p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[14px] text-ink-500">{t('workerApp.closingBalanceLabel')}</div>
                <div
                  className={`text-[32px] font-bold tabular-nums leading-tight ${
                    (ledger?.balance_paise ?? 0) < 0 ? 'text-amber-600' : 'text-brand-800'
                  }`}
                >
                  {formatINR(Math.abs(ledger?.balance_paise ?? 0))}
                </div>
                {(ledger?.advances_outstanding_paise ?? 0) > 0 ? (
                  <div className="text-[13px] font-semibold text-amber-600 tabular-nums mt-0.5">
                    {t('workersPage.advanceOutstandingLabel')}:{' '}
                    {formatINR(ledger?.advances_outstanding_paise ?? 0)}
                  </div>
                ) : null}
              </div>
              <Button
                variant="secondary"
                leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleShareStatement()}
                className="print:hidden min-h-[44px]"
              >
                {t('workerApp.shareStatementBtn')}
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-sand-200">
              <div>
                <div className="text-[14px] text-ink-500">{t('workerApp.earnedThisMonth')}</div>
                <div className="text-[20px] font-bold text-ink-900 tabular-nums">
                  {formatINR(monthEarnedPaise)}
                </div>
              </div>
              <div>
                <div className="text-[14px] text-ink-500">{t('workerApp.paidThisMonth')}</div>
                <div className="text-[20px] font-bold text-ink-900 tabular-nums">
                  {formatINR(monthPaidPaise)}
                </div>
              </div>
            </div>
          </Card>

          {paymentEntries.length === 0 ? (
            <EmptyState
              icon={<IndianRupee className="w-7 h-7" aria-hidden="true" />}
              title={t('workerApp.moneyEmptyTitle')}
              hint={t('workerApp.moneyEmptyHint')}
            />
          ) : (
            <div className="space-y-3">
              {paymentEntries.map((entry) => (
                <Card key={entry.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge tone={entry.payment_type === 'advance' ? 'warning' : 'success'}>
                          {paymentTypeLabel(entry.payment_type)}
                        </Badge>
                        <Badge tone="neutral">{(entry.mode ?? 'cash').toUpperCase()}</Badge>
                      </div>
                      <div className="text-[14px] text-ink-500">
                        {new Date(entry.date).toLocaleDateString(
                          i18n.language === 'mr' ? 'mr-IN' : 'en-IN',
                          { day: 'numeric', month: 'short', year: 'numeric' }
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[20px] font-bold text-ink-900 tabular-nums">
                        {formatINR(entry.paid_paise)}
                      </div>
                      <div
                        className={`text-[14px] font-medium tabular-nums ${
                          entry.running_balance_paise < 0 ? 'text-amber-600' : 'text-ink-500'
                        }`}
                      >
                        {t('workerApp.runningBalance')}: {formatINR(entry.running_balance_paise)}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-sand-200 flex items-center justify-between gap-2 text-[14px] text-ink-700">
                    <span>{t('workerApp.periodCoveredLabel')}</span>
                    <span className="font-medium">
                      {formatPeriod(entry.covers_from, entry.covers_to)}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {cachedAt ? (
        <div className="flex items-center justify-center gap-1.5 text-[13px] text-ink-500">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {isOfflineFallback
              ? t('workerApp.offlineCachedAt', {
                  time: formatUpdatedTime(cachedAt, i18n.language)
                })
              : t('workerApp.lastUpdatedAt', {
                  time: formatUpdatedTime(cachedAt, i18n.language)
                })}
          </span>
        </div>
      ) : null}
    </div>
  );
}
