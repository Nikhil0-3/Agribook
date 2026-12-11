import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, CheckCircle2, ChevronLeft, ChevronRight, Save, Users } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCyclePartnerships } from '../api/partnerships';
import { useCycles } from '../api/plotsAndCycles';
import {
  useApproveAttendanceBatch,
  useAttendanceList,
  useBulkMarkAttendance,
  useWorkers,
  type AttendanceItem
} from '../api/workersAndAttendance';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  DateField,
  EmptyState,
  NumberInput,
  Select,
  notify
} from '../components/ui';
import { useCapability } from '../hooks/useCapability';
import { cn } from '../lib/cn';
import { formatINR } from '../lib/money';
import { recordEntryTiming } from '../lib/researchMetrics';
import { useSeasonFilter } from '../lib/season';
import { useAuthStore } from '../stores/authStore';

interface PendingMark {
  worker_id: string;
  work_date: string;
  day_fraction: 1 | 0.5 | 0.25;
  hours_worked?: number;
  pieces?: number;
  absent?: boolean;
}

function getMonthRange(ym: string): { from: string; to: string; days: string[] } {
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    days.push(`${yStr}-${mStr}-${String(d).padStart(2, '0')}`);
  }
  return {
    from: days[0] ?? `${ym}-01`,
    to: days[days.length - 1] ?? `${ym}-28`,
    days
  };
}

function shiftMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default function Attendance() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const { season } = useSeasonFilter();
  const currentUser = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const canWrite = useCapability('attendance.write');
  const canApprove = useCapability('attendance.approve');

  const { data: cycles } = useCycles(season);
  const { data: workers } = useWorkers();

  const initialCycleId = searchParams.get('cycleId') ?? '';
  const [cycleId, setCycleId] = useState(initialCycleId);
  const [employerChoice, setEmployerChoice] = useState<'farmer' | string>('farmer');
  const [monthYm, setMonthYm] = useState(() => new Date().toISOString().slice(0, 7));
  const [mobileDate, setMobileDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [unsaved, setUnsaved] = useState<Record<string, PendingMark>>({});
  const editStartedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!cycleId && cycles && cycles.length > 0) {
      const firstActive = cycles.find((c) => c.status !== 'settled') ?? cycles[0];
      if (firstActive) setCycleId(firstActive.id);
    }
  }, [cycleId, cycles]);

  const selectedCycle = useMemo(
    () => cycles?.find((c) => c.id === cycleId) ?? null,
    [cycles, cycleId]
  );

  const { data: partners } = useCyclePartnerships(
    cycleId || undefined,
    Boolean(selectedCycle?.has_partnership)
  );
  const activePartner = partners?.find((p) => p.status !== 'closed') ?? null;

  useEffect(() => {
    if (!selectedCycle?.has_partnership) {
      setEmployerChoice('farmer');
    }
  }, [selectedCycle?.has_partnership]);

  const { from, to, days } = useMemo(() => getMonthRange(monthYm), [monthYm]);
  const { data: attendanceRows, isLoading } = useAttendanceList({
    cycle_id: cycleId || undefined,
    from,
    to
  });

  const bulkMark = useBulkMarkAttendance();
  const approveBatch = useApproveAttendanceBatch();

  const savedMap = useMemo(() => {
    const map = new Map<string, AttendanceItem>();
    for (const row of attendanceRows ?? []) {
      const key = `${row.worker_id}__${row.work_date.slice(0, 10)}`;
      map.set(key, row);
    }
    return map;
  }, [attendanceRows]);

  const unsavedEntries = Object.values(unsaved).filter((m) => !m.absent);
  const pendingApprovalRows = useMemo(
    () => (attendanceRows ?? []).filter((r) => r.status === 'draft' || r.status === 'submitted'),
    [attendanceRows]
  );

  const ownerId = typeof farm?.owner_user_id === 'string' ? farm.owner_user_id : '';
  const farmerUserId = ownerId || currentUser?.id || '';

  const setCellMark = (
    workerId: string,
    workDate: string,
    next: { day_fraction: 1 | 0.5 | 0.25; hours_worked?: number; pieces?: number; absent?: boolean }
  ) => {
    const key = `${workerId}__${workDate}`;
    if (savedMap.has(key)) return;
    editStartedAtRef.current = editStartedAtRef.current ?? Date.now();
    setUnsaved((prev) => {
      if (next.absent) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return {
        ...prev,
        [key]: {
          worker_id: workerId,
          work_date: workDate,
          ...next
        }
      };
    });
  };

  const handleDesktopCycleCell = (workerId: string, workDate: string) => {
    if (!canWrite || selectedCycle?.status === 'settled') return;
    const key = `${workerId}__${workDate}`;
    if (savedMap.has(key)) return;
    editStartedAtRef.current = editStartedAtRef.current ?? Date.now();
    const current = unsaved[key];
    if (!current) {
      setCellMark(workerId, workDate, { day_fraction: 1 });
    } else if (current.day_fraction === 1) {
      setCellMark(workerId, workDate, { day_fraction: 0.5 });
    } else {
      setCellMark(workerId, workDate, { day_fraction: 1, absent: true });
    }
  };

  const handleMarkAllPresent = (targetDate: string) => {
    if (!workers || !cycleId || selectedCycle?.status === 'settled') return;
    editStartedAtRef.current = editStartedAtRef.current ?? Date.now();
    setUnsaved((prev) => {
      const next = { ...prev };
      for (const w of workers) {
        const key = `${w.id}__${targetDate}`;
        if (!savedMap.has(key)) {
          next[key] = {
            worker_id: w.id,
            work_date: targetDate,
            day_fraction: 1,
            hours_worked: w.wage_type === 'hourly' ? 8 : undefined,
            pieces: w.wage_type === 'piece' ? 1 : undefined
          };
        }
      }
      return next;
    });
  };

  const handleSaveBatch = async () => {
    if (!cycleId || unsavedEntries.length === 0) return;

    const byDate = new Map<string, PendingMark[]>();
    for (const item of unsavedEntries) {
      const list = byDate.get(item.work_date) ?? [];
      list.push(item);
      byDate.set(item.work_date, list);
    }

    const isPartnerEmployer = Boolean(activePartner && employerChoice === activePartner.partner_user_id);
    const employerType: 'farmer' | 'partner' = isPartnerEmployer ? 'partner' : 'farmer';
    const employerUserId = isPartnerEmployer ? activePartner?.partner_user_id : farmerUserId;
    const isOwnerAutoApprove = canApprove && currentUser?.role === 'owner';

    try {
      const startMs = editStartedAtRef.current ?? Date.now();
      const savedRows: AttendanceItem[] = [];
      for (const [workDate, list] of byDate.entries()) {
        const created = await bulkMark.mutateAsync({
          cycle_id: cycleId,
          work_date: workDate,
          rows: list.map((item) => {
            const w = workers?.find((x) => x.id === item.worker_id);
            return {
              worker_id: item.worker_id,
              employer_type: employerType,
              employer_user_id: employerUserId,
              day_fraction: item.day_fraction,
              wage_type: w?.wage_type ?? 'daily',
              hours_worked: item.hours_worked ?? 0,
              pieces: item.pieces ?? 0
            };
          })
        });
        savedRows.push(...created);
      }

      if (isOwnerAutoApprove) {
        const toApproveIds = savedRows
          .filter((r) => r.status !== 'approved' && r.status !== 'void')
          .map((r) => r.id);
        if (toApproveIds.length > 0) {
          await approveBatch.mutateAsync({
            attendance_ids: toApproveIds,
            paid_by_user_id: employerUserId
          });
        }
      }

      await queryClient.refetchQueries({ queryKey: ['attendance'] });
      recordEntryTiming({
        operation: 'attendance',
        startedAtMs: startMs,
        offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
        language: i18n.language,
        entriesAdded: unsavedEntries.length
      });
      editStartedAtRef.current = null;
      setUnsaved({});
      notify.success(
        isOwnerAutoApprove ? t('attendancePage.savedAndApprovedMsg') : t('attendancePage.savedMsg')
      );
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleApprovePending = async () => {
    if (pendingApprovalRows.length === 0) return;
    const isPartnerPayer = Boolean(activePartner && employerChoice === activePartner.partner_user_id);
    const paidBy = isPartnerPayer ? activePartner?.partner_user_id : farmerUserId;

    try {
      await approveBatch.mutateAsync({
        attendance_ids: pendingApprovalRows.map((r) => r.id),
        paid_by_user_id: paidBy
      });
      notify.success(t('attendancePage.approvedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('attendancePage.title')}
        subtitle={t('attendancePage.subtitle')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && unsavedEntries.length > 0 ? (
              <Button
                variant="primary"
                leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                loading={bulkMark.isPending || approveBatch.isPending}
                onClick={() => void handleSaveBatch()}
              >
                {canApprove && currentUser?.role === 'owner'
                  ? t('attendancePage.saveAndApproveChanges', { count: unsavedEntries.length })
                  : t('attendancePage.saveChanges', { count: unsavedEntries.length })}
              </Button>
            ) : null}

            {canApprove && pendingApprovalRows.length > 0 ? (
              <Button
                variant="secondary"
                leftIcon={<CheckCircle2 className="w-4 h-4 text-brand-700" aria-hidden="true" />}
                loading={approveBatch.isPending}
                onClick={() => void handleApprovePending()}
              >
                {t('attendancePage.approvePending', { count: pendingApprovalRows.length })}
              </Button>
            ) : null}
          </div>
        }
      />

      {!cycles || cycles.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck className="w-6 h-6" aria-hidden="true" />}
          title={t('attendancePage.noCycleTitle')}
          hint={t('attendancePage.noCycleHint')}
        />
      ) : (
        <>
          <Card className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <Select
              label={t('attendancePage.selectCycle')}
              value={cycleId}
              onChange={(e) => {
                setCycleId(e.target.value);
                setUnsaved({});
              }}
              options={cycles.map((c) => ({
                value: c.id,
                label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
              }))}
            />

            {selectedCycle?.has_partnership && activePartner ? (
              <Select
                label={t('attendancePage.employerLabel')}
                value={employerChoice}
                onChange={(e) => setEmployerChoice(e.target.value)}
                options={[
                  { value: 'farmer', label: t('expensesPage.farmerOption') },
                  { value: activePartner.partner_user_id, label: activePartner.partner_name }
                ]}
              />
            ) : (
              <div className="text-sm text-ink-500 pb-2">
                {t('attendancePage.employerLabel')}:{' '}
                <strong className="text-ink-900">{t('expensesPage.farmerOption')}</strong>
              </div>
            )}

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:col-span-1">
              <div className="hidden md:flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('ui.previous')}
                  onClick={() => setMonthYm((prev) => shiftMonth(prev, -1))}
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </Button>
                <span className="text-sm font-semibold text-ink-900 min-w-[90px] text-center">
                  {monthYm}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('ui.next')}
                  onClick={() => setMonthYm((prev) => shiftMonth(prev, 1))}
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>

              {canWrite && selectedCycle?.status !== 'settled' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full md:w-auto min-h-[44px]"
                  onClick={() => handleMarkAllPresent(mobileDate)}
                >
                  {t('attendancePage.markAllPresent')}
                </Button>
              ) : null}
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-600 px-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex w-5 h-5 items-center justify-center rounded bg-brand-100 text-brand-800 font-bold">
                  P
                </span>
                {t('attendancePage.approvedBadge')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex w-5 h-5 items-center justify-center rounded bg-blue-50 text-blue-600 font-semibold">
                  P
                </span>
                {t('attendancePage.draftBadge')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex w-5 h-5 items-center justify-center rounded bg-amber-50 text-amber-600 font-bold ring-1 ring-inset ring-amber-600/40">
                  P*
                </span>
                {t('attendancePage.unsavedBadge')}
              </span>
            </div>
            {canApprove && pendingApprovalRows.length > 0 ? (
              <span className="text-blue-700 font-medium">
                {t('attendancePage.pendingApprovalHint', { count: pendingApprovalRows.length })}
              </span>
            ) : null}
          </div>

          {!workers || workers.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" aria-hidden="true" />}
              title={t('workersPage.emptyTitle')}
              hint={t('workersPage.emptyHint')}
            />
          ) : (
            <>
              {/* Desktop / Tablet Month Grid */}
              <div className="hidden md:block space-y-1.5">
                <div className="text-xs text-ink-500 flex items-center justify-between px-1">
                  <span>{t('attendancePage.scrollHint')}</span>
                  <span className="tabular-nums font-medium">{monthYm}</span>
                </div>
                <div className="rounded-card border border-sand-200 bg-surface overflow-x-auto">
                {isLoading ? (
                  <div className="h-52 animate-pulse bg-sand-100" />
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-sand-100 border-b border-sand-200">
                        <th className="sticky left-0 z-10 bg-sand-100 py-2.5 px-3 text-left font-semibold text-ink-900 min-w-[160px] border-r border-sand-200">
                          {t('workersPage.title')}
                        </th>
                        {days.map((ymd) => (
                          <th
                            key={ymd}
                            className="py-2 px-1 text-center font-medium text-ink-700 min-w-[34px]"
                          >
                            {Number(ymd.slice(8))}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand-200">
                      {workers.map((worker) => (
                        <tr key={worker.id} className="hover:bg-sand-50/60">
                          <td className="sticky left-0 z-10 bg-surface py-2 px-3 font-medium text-ink-900 border-r border-sand-200">
                            <div className="truncate max-w-[150px]">{worker.name}</div>
                          </td>
                          {days.map((ymd) => {
                            const key = `${worker.id}__${ymd}`;
                            const saved = savedMap.get(key);
                            const pending = unsaved[key];

                            let cellLabel = '—';
                            let cellClass = 'text-ink-300 hover:bg-sand-100';

                            if (saved) {
                              cellLabel = saved.day_fraction === 1 ? 'P' : 'H';
                              cellClass =
                                saved.status === 'approved'
                                  ? 'bg-brand-100 text-brand-800 font-bold'
                                  : 'bg-blue-50 text-blue-600 font-semibold';
                            } else if (pending && !pending.absent) {
                              cellLabel = pending.day_fraction === 1 ? 'P*' : 'H*';
                              cellClass =
                                'bg-amber-50 text-amber-600 font-bold ring-1 ring-inset ring-amber-600/40';
                            }

                            return (
                              <td key={ymd} className="p-0.5 text-center">
                                <button
                                  type="button"
                                  disabled={Boolean(saved) || selectedCycle?.status === 'settled'}
                                  onClick={() => handleDesktopCycleCell(worker.id, ymd)}
                                  className={cn(
                                    'w-8 h-8 rounded text-xs transition-colors flex items-center justify-center mx-auto',
                                    cellClass
                                  )}
                                >
                                  {cellLabel}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                </div>
              </div>

              {/* Mobile Day Cards */}
              <div className="md:hidden space-y-3">
                <DateField label={t('ledger.colDate')} value={mobileDate} onChange={setMobileDate} />

                {workers.map((worker) => {
                  const key = `${worker.id}__${mobileDate}`;
                  const saved = savedMap.get(key);
                  const pending = unsaved[key];
                  const activeFraction = saved?.day_fraction ?? pending?.day_fraction ?? null;

                  return (
                    <Card key={worker.id} className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-base font-semibold text-ink-900">{worker.name}</div>
                          <div className="text-caption text-ink-500">
                            {worker.wage_type === 'hourly'
                              ? formatINR(worker.hourly_rate_paise)
                              : worker.wage_type === 'piece'
                                ? formatINR(worker.piece_rate_paise)
                                : formatINR(worker.daily_rate_paise)}
                          </div>
                        </div>

                        {saved ? (
                          <Badge tone={saved.status === 'approved' ? 'success' : 'info'}>
                            {saved.status === 'approved'
                              ? t('attendancePage.approvedBadge')
                              : t('attendancePage.draftBadge')}
                          </Badge>
                        ) : pending && !pending.absent ? (
                          <Badge tone="warning">{t('attendancePage.unsavedBadge')}</Badge>
                        ) : null}
                      </div>

                      {!saved && worker.wage_type === 'hourly' ? (
                        <NumberInput
                          label={t('attendancePage.hoursLabel')}
                          min={0}
                          step="0.5"
                          value={pending?.hours_worked ?? 8}
                          onChange={(e) =>
                            setCellMark(worker.id, mobileDate, {
                              day_fraction: 1,
                              hours_worked: Number(e.target.value) || 0
                            })
                          }
                        />
                      ) : !saved && worker.wage_type === 'piece' ? (
                        <NumberInput
                          label={t('attendancePage.piecesLabel')}
                          min={0}
                          step="1"
                          value={pending?.pieces ?? 1}
                          onChange={(e) =>
                            setCellMark(worker.id, mobileDate, {
                              day_fraction: 1,
                              pieces: Number(e.target.value) || 0
                            })
                          }
                        />
                      ) : null}

                      <div className="grid grid-cols-3 gap-2">
                        <Button
                          variant={activeFraction === 1 ? 'primary' : 'secondary'}
                          disabled={Boolean(saved) || selectedCycle?.status === 'settled'}
                          onClick={() =>
                            setCellMark(worker.id, mobileDate, {
                              day_fraction: 1,
                              hours_worked: worker.wage_type === 'hourly' ? 8 : undefined,
                              pieces: worker.wage_type === 'piece' ? 1 : undefined
                            })
                          }
                        >
                          {t('attendancePage.fullDay')}
                        </Button>
                        <Button
                          variant={activeFraction === 0.5 ? 'primary' : 'secondary'}
                          disabled={Boolean(saved) || selectedCycle?.status === 'settled'}
                          onClick={() =>
                            setCellMark(worker.id, mobileDate, {
                              day_fraction: 0.5,
                              hours_worked: worker.wage_type === 'hourly' ? 4 : undefined
                            })
                          }
                        >
                          {t('attendancePage.halfDay')}
                        </Button>
                        <Button
                          variant={!saved && !pending ? 'danger' : 'ghost'}
                          disabled={Boolean(saved) || selectedCycle?.status === 'settled'}
                          onClick={() =>
                            setCellMark(worker.id, mobileDate, { day_fraction: 1, absent: true })
                          }
                        >
                          {t('attendancePage.absent')}
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>

              {(canWrite && unsavedEntries.length > 0) ||
              (canApprove && pendingApprovalRows.length > 0) ? (
                <div className="md:hidden sticky bottom-20 z-10 rounded-card border border-sand-200 bg-surface p-3 shadow-card flex flex-col gap-2">
                  {canWrite && unsavedEntries.length > 0 ? (
                    <Button
                      variant="primary"
                      className="w-full min-h-[44px]"
                      leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                      loading={bulkMark.isPending || approveBatch.isPending}
                      onClick={() => void handleSaveBatch()}
                    >
                      {canApprove && currentUser?.role === 'owner'
                        ? t('attendancePage.saveAndApproveChanges', { count: unsavedEntries.length })
                        : t('attendancePage.saveChanges', { count: unsavedEntries.length })}
                    </Button>
                  ) : null}
                  {canApprove && pendingApprovalRows.length > 0 ? (
                    <Button
                      variant="secondary"
                      className="w-full min-h-[44px]"
                      leftIcon={<CheckCircle2 className="w-4 h-4 text-brand-700" aria-hidden="true" />}
                      loading={approveBatch.isPending}
                      onClick={() => void handleApprovePending()}
                    >
                      {t('attendancePage.approvePending', { count: pendingApprovalRows.length })}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
