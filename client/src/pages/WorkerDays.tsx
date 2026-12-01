import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageSquare,
  Send
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  currentMonthKey,
  useWorkerDayQuery,
  useWorkerLatestAttendance,
  useWorkerMonthData
} from '../api/workerApp';
import type { AttendanceItem } from '../api/workersAndAttendance';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Sheet,
  notify
} from '../components/ui';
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

export default function WorkerDays() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const [manualMonth, setManualMonth] = useState(false);
  const [selectedDay, setSelectedDay] = useState<AttendanceItem | null>(null);
  const [queryOpen, setQueryOpen] = useState(false);
  const [queryText, setQueryText] = useState('');

  const { data, cachedAt, isLoading, isError, isOfflineFallback, refetch } =
    useWorkerMonthData(user?.id, monthKey);
  const { data: latestAttendance, isLoading: latestLoading } = useWorkerLatestAttendance(user?.id);
  const dayQueryMutation = useWorkerDayQuery();

  const attendanceRows = useMemo(() => data?.attendance ?? [], [data?.attendance]);

  const byDateMap = useMemo(() => {
    const map = new Map<string, AttendanceItem[]>();
    for (const row of attendanceRows) {
      if (row.status === 'void') continue;
      const key = row.work_date.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return map;
  }, [attendanceRows]);

  const calendarCells = useMemo(() => {
    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const monthIndex = Number(mStr) - 1;
    const firstWeekday = new Date(year, monthIndex, 1).getDay();
    const totalDays = new Date(year, monthIndex + 1, 0).getDate();
    const mm = String(monthIndex + 1).padStart(2, '0');

    const cells: Array<{ day: number | null; ymd: string | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ day: null, ymd: null });
    }
    for (let d = 1; d <= totalDays; d += 1) {
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, ymd: `${year}-${mm}-${dd}` });
    }
    return cells;
  }, [monthKey]);

  const weekdayLabels = useMemo(() => {
    const base = [0, 1, 2, 3, 4, 5, 6];
    return base.map((offset) => {
      const d = new Date(2026, 10, 1 + offset); // Nov 1 2026 is Sunday
      return d.toLocaleDateString(i18n.language === 'mr' ? 'mr-IN' : 'en-IN', {
        weekday: 'short'
      });
    });
  }, [i18n.language]);

  const employerLabel = (type: 'farmer' | 'partner') =>
    type === 'partner' ? t('workerApp.employerPartner') : t('workerApp.employerFarmer');

  const handleOpenDay = (row: AttendanceItem) => {
    setSelectedDay(row);
    setQueryOpen(false);
    setQueryText('');
  };

  const handleSendQuery = async () => {
    if (!selectedDay || !queryText.trim()) return;
    try {
      await dayQueryMutation.mutateAsync({
        attendance_id: selectedDay.id,
        work_date: selectedDay.work_date.slice(0, 10),
        message: queryText.trim()
      });
      notify.success(t('workerApp.querySentMsg'));
      setQueryOpen(false);
      setQueryText('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const nonVoidRows = useMemo(
    () =>
      attendanceRows
        .filter((r) => r.status !== 'void')
        .sort((a, b) => b.work_date.localeCompare(a.work_date)),
    [attendanceRows]
  );

  const latestAttendanceMonth = useMemo(() => {
    if (latestAttendance?.work_date) {
      return latestAttendance.work_date.slice(0, 7);
    }
    const wageEntries = (data?.ledger?.entries ?? []).filter((e) => e.kind === 'wage');
    const lastWage = wageEntries[wageEntries.length - 1];
    return lastWage ? lastWage.date.slice(0, 7) : null;
  }, [latestAttendance, data?.ledger?.entries]);

  useEffect(() => {
    if (manualMonth) return;
    if (monthKey !== currentMonthKey()) return;
    if (isLoading || latestLoading) return;
    if (nonVoidRows.length === 0 && latestAttendanceMonth && latestAttendanceMonth !== monthKey) {
      setMonthKey(latestAttendanceMonth);
    }
  }, [manualMonth, monthKey, isLoading, latestLoading, nonVoidRows.length, latestAttendanceMonth]);

  return (
    <div className="space-y-5 text-[16px]">
      {/* Month Switcher */}
      <Card className="p-3 flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('workerApp.prevMonth')}
          onClick={() => {
            setManualMonth(true);
            setMonthKey((m) => shiftMonth(m, -1));
          }}
          leftIcon={<ChevronLeft className="w-5 h-5" aria-hidden="true" />}
        />
        <h1 className="text-[18px] font-bold text-ink-900 text-center">
          {formatMonthTitle(monthKey, i18n.language)}
        </h1>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('workerApp.nextMonth')}
          onClick={() => {
            setManualMonth(true);
            setMonthKey((m) => shiftMonth(m, 1));
          }}
          rightIcon={<ChevronRight className="w-5 h-5" aria-hidden="true" />}
        />
      </Card>

      {isLoading ? (
        <Card className="h-72 animate-pulse bg-sand-100" />
      ) : isError ? (
        <Card className="p-6 text-center space-y-3">
          <p className="text-[16px] text-ink-700">{t('workerApp.offlineNoCache')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : (
        <>
          {/* Month Calendar */}
          <Card className="p-3 space-y-2">
            <div className="grid grid-cols-7 gap-1 text-center text-[12px] font-semibold text-ink-500">
              {weekdayLabels.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell.day || !cell.ymd) {
                  return <div key={`empty-${idx}`} className="min-h-[60px]" />;
                }
                const dayRows = byDateMap.get(cell.ymd) ?? [];
                const firstRow = dayRows[0] ?? null;
                const isApproved = firstRow?.status === 'approved';

                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    disabled={!firstRow}
                    onClick={() => {
                      if (firstRow) handleOpenDay(firstRow);
                    }}
                    className={`min-h-[64px] rounded border p-1 flex flex-col items-start justify-between text-left transition-colors ${
                      firstRow
                        ? isApproved
                          ? 'border-brand-500/40 bg-brand-50/80 hover:bg-brand-100/70 cursor-pointer'
                          : 'border-amber-600/30 bg-amber-50 hover:bg-amber-50/80 cursor-pointer'
                        : 'border-sand-200/70 bg-surface text-ink-500 cursor-default'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between gap-1">
                      <span className="text-[13px] font-semibold tabular-nums text-ink-900">
                        {cell.day}
                      </span>
                      {firstRow ? (
                        <span
                          className={`w-2 h-2 rounded-chip shrink-0 ${
                            isApproved ? 'bg-brand-600' : 'bg-amber-600'
                          }`}
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>
                    {firstRow ? (
                      <div className="w-full min-w-0 space-y-0.5">
                        <div className="text-[10px] font-semibold text-ink-900 truncate">
                          {firstRow.crop_name ?? t('cycles.title')}
                        </div>
                        <div className="text-[10px] text-ink-500 truncate">
                          {employerLabel(firstRow.employer_type)}
                        </div>
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </Card>

          {/* List or Friendly Empty State */}
          {nonVoidRows.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-7 h-7" aria-hidden="true" />}
              title={t('workerApp.emptyMonthTitle')}
              hint={t('workerApp.emptyMonthHint')}
            />
          ) : (
            <div className="space-y-3">
              {nonVoidRows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => handleOpenDay(row)}
                  className="w-full text-left rounded-card border border-sand-200 bg-surface p-4 hover:border-brand-500 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-ink-900">
                        {new Date(row.work_date).toLocaleDateString(
                          i18n.language === 'mr' ? 'mr-IN' : 'en-IN',
                          { day: 'numeric', month: 'short' }
                        )}
                      </span>
                      <span className="font-semibold text-ink-700 truncate">
                        {row.crop_name ?? t('cycles.title')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge tone={row.status === 'approved' ? 'success' : 'warning'}>
                        {row.status === 'approved'
                          ? t('workerApp.statusApproved')
                          : t('workerApp.statusPending')}
                      </Badge>
                      <Badge tone="neutral">{employerLabel(row.employer_type)}</Badge>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[18px] font-bold text-ink-900 tabular-nums">
                      {formatINR(row.wage_paise + row.overtime_paise)}
                    </div>
                    <div className="text-[13px] text-ink-500 tabular-nums">
                      {row.hours_worked > 0
                        ? `${row.hours_worked} ${t('workerApp.hoursUnit')}`
                        : `${row.day_fraction} ${t('workerApp.dayUnit')}`}
                    </div>
                  </div>
                </button>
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

      {/* Day Detail Sheet + Raise a Query */}
      <Sheet
        open={Boolean(selectedDay)}
        onClose={() => setSelectedDay(null)}
        title={
          selectedDay
            ? new Date(selectedDay.work_date).toLocaleDateString(
                i18n.language === 'mr' ? 'mr-IN' : 'en-IN',
                { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }
              )
            : ''
        }
      >
        {selectedDay ? (
          <div className="space-y-5 text-[16px]">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-ink-900 text-[18px]">
                {selectedDay.crop_name ?? t('cycles.title')}
              </div>
              <Badge tone={selectedDay.status === 'approved' ? 'success' : 'warning'}>
                {selectedDay.status === 'approved'
                  ? t('workerApp.statusApproved')
                  : t('workerApp.statusPending')}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-card bg-sand-50 border border-sand-200 p-4">
              <div>
                <div className="text-[13px] text-ink-500">{t('workerApp.hoursWorkedLabel')}</div>
                <div className="font-semibold text-ink-900 tabular-nums">
                  {selectedDay.hours_worked > 0
                    ? `${selectedDay.hours_worked} ${t('workerApp.hoursUnit')}`
                    : `${selectedDay.day_fraction} ${t('workerApp.dayUnit')}`}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">{t('workerApp.rateLabel')}</div>
                <div className="font-semibold text-ink-900 tabular-nums">
                  {formatINR(selectedDay.rate_paise)}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">{t('workerApp.computedWageLabel')}</div>
                <div className="text-[20px] font-bold text-brand-800 tabular-nums">
                  {formatINR(selectedDay.wage_paise + selectedDay.overtime_paise)}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">{t('workerApp.employerLabel')}</div>
                <div className="font-semibold text-ink-900">
                  {employerLabel(selectedDay.employer_type)}
                </div>
              </div>
            </div>

            {!queryOpen ? (
              <Button
                variant="secondary"
                className="w-full min-h-[48px]"
                leftIcon={<MessageSquare className="w-5 h-5" aria-hidden="true" />}
                onClick={() => setQueryOpen(true)}
              >
                {t('workerApp.raiseQueryBtn')}
              </Button>
            ) : (
              <div className="space-y-3 border-t border-sand-200 pt-4">
                <Input
                  label={t('workerApp.queryInputLabel')}
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  placeholder={t('workerApp.queryPlaceholder')}
                />
                <div className="flex items-center justify-end gap-2">
                  <Button variant="ghost" onClick={() => setQueryOpen(false)}>
                    {t('ui.cancel')}
                  </Button>
                  <Button
                    variant="primary"
                    loading={dayQueryMutation.isPending}
                    disabled={!queryText.trim()}
                    leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleSendQuery()}
                  >
                    {t('workerApp.sendQueryBtn')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
