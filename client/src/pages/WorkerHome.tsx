import React, { useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, IndianRupee } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  currentMonthKey,
  useWorkerActiveCycles,
  useWorkerLatestAttendance,
  useWorkerMonthData,
  useWorkerSelfMark
} from '../api/workerApp';
import {
  Badge,
  Button,
  Card,
  FileUpload,
  Modal,
  Select,
  notify
} from '../components/ui';
import { compressImageFile } from '../lib/imageCompress';
import { uploadCompressedPhoto } from '../api/uploads';
import { formatDate, formatDateTime, formatINR } from '../lib/format';
import { useAuthStore } from '../stores/authStore';

function formatMonthName(monthKey: string, locale: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  const d = new Date(year, monthIndex, 1);
  const currentYear = new Date().getFullYear();
  return formatDate(
    d,
    { month: 'long', ...(year !== currentYear ? { year: 'numeric' } : {}) },
    locale
  );
}

function formatUpdatedTime(iso: string | null, locale: string): string {
  if (!iso) return '—';
  return formatDateTime(
    iso,
    { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
    locale
  );
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `self-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function WorkerHome() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const monthKey = useMemo(() => currentMonthKey(), []);
  const todayYmd = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const farmSettings = (farm?.settings ?? {}) as { worker_self_mark?: boolean };
  const selfMarkEnabled = Boolean(farmSettings.worker_self_mark);

  const { data, cachedAt, isLoading, isError, isOfflineFallback, refetch } =
    useWorkerMonthData(user?.id, monthKey);
  const { data: activeCycles } = useWorkerActiveCycles(selfMarkEnabled);
  const selfMarkMutation = useWorkerSelfMark();

  const [markOpen, setMarkOpen] = useState(false);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  const ledger = data?.ledger ?? null;
  const attendanceRows = useMemo(() => data?.attendance ?? [], [data?.attendance]);

  const monthStats = useMemo(() => {
    let daysWorked = 0;
    let earnedPaise = 0;
    let pendingDays = 0;
    let markedToday = false;

    for (const row of attendanceRows) {
      if (row.status === 'void') continue;
      if (row.work_date.slice(0, 10) === todayYmd) {
        markedToday = true;
      }
      daysWorked += row.day_fraction || 0;
      earnedPaise += (row.wage_paise || 0) + (row.overtime_paise || 0);
      if (row.status === 'draft' || row.status === 'submitted') {
        pendingDays += 1;
      }
    }

    return { daysWorked, earnedPaise, pendingDays, markedToday };
  }, [attendanceRows, todayYmd]);

  const balancePaise = ledger?.balance_paise ?? 0;
  const isAdvance = balancePaise < 0;

  const { data: latestAttendance } = useWorkerLatestAttendance(
    user?.id,
    !isLoading && monthStats.daysWorked === 0
  );

  const earlierStats = useMemo(() => {
    const entries = ledger?.entries ?? [];
    const earlierWages = entries.filter(
      (e) => e.kind === 'wage' && e.date.slice(0, 7) !== monthKey
    );
    if (earlierWages.length > 0) {
      const lastEntry = earlierWages[earlierWages.length - 1];
      const lastMonthKey = lastEntry.date.slice(0, 7);
      const monthWages = earlierWages.filter((e) => e.date.slice(0, 7) === lastMonthKey);
      const distinctMonths = new Set(earlierWages.map((e) => e.date.slice(0, 7))).size;
      const daysWorked = monthWages.reduce((sum, e) => sum + (e.day_fraction ?? 1), 0);
      const earnedPaise = monthWages.reduce((sum, e) => sum + (e.earned_paise || 0), 0);
      return {
        monthKey: lastMonthKey,
        daysWorked,
        earnedPaise,
        multipleMonths: distinctMonths > 1
      };
    }

    const earlierPayments = entries.filter(
      (e) => e.kind === 'payment' && e.date.slice(0, 7) !== monthKey
    );
    if (earlierPayments.length > 0) {
      const lastPay = earlierPayments[earlierPayments.length - 1];
      return {
        monthKey: lastPay.date.slice(0, 7),
        daysWorked: 0,
        earnedPaise: 0,
        multipleMonths: false
      };
    }

    if (latestAttendance?.work_date && latestAttendance.work_date.slice(0, 7) !== monthKey) {
      return {
        monthKey: latestAttendance.work_date.slice(0, 7),
        daysWorked: latestAttendance.day_fraction || 0,
        earnedPaise: (latestAttendance.wage_paise || 0) + (latestAttendance.overtime_paise || 0),
        multipleMonths: false
      };
    }

    return null;
  }, [ledger?.entries, monthKey, latestAttendance]);

  const currentMonthName = useMemo(
    () => formatMonthName(monthKey, i18n.language),
    [monthKey, i18n.language]
  );

  const earlierMonthName = useMemo(
    () => (earlierStats ? formatMonthName(earlierStats.monthKey, i18n.language) : ''),
    [earlierStats, i18n.language]
  );

  const balanceSentence = useMemo(() => {
    const absFormatted = formatINR(Math.abs(balancePaise));

    if (monthStats.daysWorked > 0) {
      const isOne = monthStats.daysWorked === 1;
      if (balancePaise > 0) {
        return t(isOne ? 'workerApp.dueContextCurrentOne' : 'workerApp.dueContextCurrentMany', {
          amount: absFormatted,
          count: monthStats.daysWorked,
          month: currentMonthName
        });
      }
      if (balancePaise < 0) {
        return t(
          isOne ? 'workerApp.advanceContextCurrentOne' : 'workerApp.advanceContextCurrentMany',
          {
            amount: absFormatted,
            count: monthStats.daysWorked,
            month: currentMonthName
          }
        );
      }
      return t(isOne ? 'workerApp.settledContextCurrentOne' : 'workerApp.settledContextCurrentMany', {
        count: monthStats.daysWorked,
        month: currentMonthName
      });
    }

    if (earlierStats) {
      if (balancePaise > 0) {
        if (earlierStats.multipleMonths || earlierStats.daysWorked <= 0) {
          return t('workerApp.dueContextEarlierMultiple', {
            amount: absFormatted,
            month: earlierMonthName
          });
        }
        return t(
          earlierStats.daysWorked === 1
            ? 'workerApp.dueContextEarlierOne'
            : 'workerApp.dueContextEarlierMany',
          {
            amount: absFormatted,
            count: earlierStats.daysWorked,
            month: earlierMonthName
          }
        );
      }
      if (balancePaise < 0) {
        return t('workerApp.advanceContextEarlier', {
          amount: absFormatted,
          month: earlierMonthName
        });
      }
      return t('workerApp.settledContextEarlier', {
        month: earlierMonthName
      });
    }

    if (balancePaise > 0) {
      return t('workerApp.willBePaidToYou', { amount: absFormatted });
    }
    if (balancePaise < 0) {
      return t('workerApp.advanceTakenSentence', { amount: absFormatted });
    }
    return t('workerApp.settledZeroSentence');
  }, [balancePaise, monthStats.daysWorked, currentMonthName, earlierStats, earlierMonthName, t]);

  const showEarlierSummaryCards =
    monthStats.daysWorked === 0 &&
    monthStats.earnedPaise === 0 &&
    Boolean(earlierStats && earlierStats.daysWorked > 0);

  const handleOpenSelfMark = () => {
    setSelectedCycleId(activeCycles?.[0]?.id ?? '');
    setPhotoUrl('');
    setMarkOpen(true);
  };

  const handlePhotoSelect = async (file: File | null) => {
    if (!file) {
      setPhotoUrl('');
      return;
    }
    setCompressingPhoto(true);
    try {
      const compressed = await compressImageFile(file);
      const uploadedUrl = await uploadCompressedPhoto(compressed, 'general');
      setPhotoUrl(uploadedUrl);
    } catch (err) {
      const msg =
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'PHOTO_QUEUE_LIMIT_EXCEEDED'
          ? t('expensesPage.photoQueueFullError')
          : t('expensesPage.photoTooLargeToProcess');
      notify.error(msg);
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSubmitSelfMark = async () => {
    try {
      await selfMarkMutation.mutateAsync({
        cycle_id: selectedCycleId || activeCycles?.[0]?.id || undefined,
        photo_url: photoUrl,
        client_uuid: makeUuid()
      });
      notify.success(t('workerApp.selfMarkedMsg'));
      setMarkOpen(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Card className="h-44 animate-pulse bg-sand-100" />
        <div className="grid grid-cols-2 gap-3">
          <Card className="h-28 animate-pulse bg-sand-100" />
          <Card className="h-28 animate-pulse bg-sand-100" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <Card className="p-6 text-center space-y-3">
        <p className="text-[16px] text-ink-700">{t('workerApp.offlineNoCache')}</p>
        <Button variant="secondary" onClick={() => void refetch()}>
          {t('common.retry')}
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-5 text-[16px]">
      {/* Hero Balance Card — 32px+ balance, amber for negative (advance), never red/error */}
      <Card
        variant={isAdvance ? 'default' : 'brand'}
        className={`p-6 space-y-2.5 shadow-card ${
          isAdvance ? 'bg-amber-50 border-amber-600/30' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div
            className={`text-[14px] font-semibold uppercase tracking-wide ${
              isAdvance ? 'text-amber-600' : 'text-brand-800'
            }`}
          >
            {t('workerApp.balanceLabel')}
          </div>
          <span
            aria-hidden="true"
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              isAdvance ? 'bg-surface text-amber-600' : 'bg-surface text-brand-700'
            }`}
          >
            <IndianRupee className="w-4 h-4" />
          </span>
        </div>
        <div
          className={`text-[34px] sm:text-[38px] leading-tight tracking-[-0.02em] font-bold tabular-nums ${
            isAdvance ? 'text-amber-600' : 'text-ink-900'
          }`}
        >
          {formatINR(Math.abs(balancePaise))}
        </div>
        <p
          className={`text-[17px] font-semibold ${
            isAdvance ? 'text-amber-600' : 'text-brand-800'
          }`}
        >
          {balanceSentence}
        </p>
        {(ledger?.advances_outstanding_paise ?? 0) > 0 ? (
          <div className="text-[14px] font-semibold text-amber-600 tabular-nums">
            {t('workersPage.advanceOutstandingLabel')}:{' '}
            {formatINR(ledger?.advances_outstanding_paise ?? 0)}
          </div>
        ) : null}
      </Card>

      {/* Days Worked + Earned (shows earlier active month when current month has none) */}
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4 space-y-1.5">
          <div className="text-[13px] font-semibold text-ink-500">
            {showEarlierSummaryCards
              ? t('workerApp.daysWorkedInMonth', { month: earlierMonthName })
              : t('workerApp.daysWorkedThisMonth')}
          </div>
          <div className="text-[28px] leading-tight font-bold text-ink-900 tabular-nums">
            {showEarlierSummaryCards && earlierStats ? earlierStats.daysWorked : monthStats.daysWorked}
          </div>
          {monthStats.pendingDays > 0 ? (
            <Badge tone="warning">
              {t('workerApp.pendingApprovalNote', { count: monthStats.pendingDays })}
            </Badge>
          ) : null}
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="text-[13px] font-semibold text-ink-500">
            {showEarlierSummaryCards
              ? t('workerApp.earnedInMonth', { month: earlierMonthName })
              : t('workerApp.earnedThisMonth')}
          </div>
          <div className="text-[28px] leading-tight font-bold text-brand-800 tabular-nums">
            {formatINR(
              showEarlierSummaryCards && earlierStats
                ? earlierStats.earnedPaise
                : monthStats.earnedPaise
            )}
          </div>
        </Card>
      </div>

      {/* Self-mark ONLY rendered when settings.worker_self_mark is enabled */}
      {selfMarkEnabled ? (
        monthStats.markedToday ? (
          <Card className="p-4 bg-brand-50/70 border-brand-100 flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-brand-700 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-brand-800">{t('workerApp.todayMarkedDone')}</span>
          </Card>
        ) : (
          <Button
            variant="primary"
            onClick={handleOpenSelfMark}
            leftIcon={<CalendarCheck className="w-6 h-6" aria-hidden="true" />}
            className="w-full min-h-[58px] text-[18px] font-bold"
          >
            {t('workerApp.markTodayBtn')}
          </Button>
        )
      ) : null}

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

      {selfMarkEnabled ? (
        <Modal
          open={markOpen}
          onClose={() => setMarkOpen(false)}
          title={t('workerApp.selfMarkTitle')}
          size="sm"
          footer={
            <>
              <Button variant="ghost" onClick={() => setMarkOpen(false)}>
                {t('ui.cancel')}
              </Button>
              <Button
                variant="primary"
                loading={selfMarkMutation.isPending || compressingPhoto}
                onClick={() => void handleSubmitSelfMark()}
              >
                {t('workerApp.confirmMarkTodayBtn')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {activeCycles && activeCycles.length > 1 ? (
              <Select
                label={t('workerApp.selectCropLabel')}
                value={selectedCycleId}
                onChange={(e) => setSelectedCycleId(e.target.value)}
                options={activeCycles.map((c) => ({
                  value: c.id,
                  label: c.plot_name ? `${c.crop_name} • ${c.plot_name}` : c.crop_name
                }))}
              />
            ) : null}

            <FileUpload
              label={t('workerApp.photoOptionalLabel')}
              previewUrl={photoUrl || null}
              onFileSelect={(f) => void handlePhotoSelect(f)}
              onClear={() => setPhotoUrl('')}
            />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
