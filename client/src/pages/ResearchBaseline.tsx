import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  Clock,
  Download,
  Pause,
  Play,
  RotateCcw,
  Save,
  ShieldCheck
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { downloadAnonymisedResearchExport } from '../api/farms';
import { SusSurveyModal } from '../components/domain/SusSurveyModal';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  SectionCard,
  Select,
  StatCard,
  notify
} from '../components/ui';
import { formatDateTime, formatNumber } from '../lib/format';
import {
  exportLocalResearchDataset,
  readResearchStore,
  saveBaselineTrial,
  type PaperBaselineTrial
} from '../lib/researchMetrics';
import { useAuthStore } from '../stores/authStore';

function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export default function ResearchBaseline() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === 'owner' || user?.role === 'superadmin';

  const [store, setStore] = useState(() => readResearchStore());
  const [susOpen, setSusOpen] = useState(false);
  const [exportingServer, setExportingServer] = useState(false);

  // Stopwatch state for timing paper-based reconciliation
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [taskType, setTaskType] = useState<PaperBaselineTrial['task_type']>('monthly_reconciliation');
  const [entryCount, setEntryCount] = useState('10');
  const [errorsNoted, setErrorsNoted] = useState('0');

  useEffect(() => {
    const refresh = () => setStore(readResearchStore());
    window.addEventListener('agribook:research-updated', refresh);
    return () => window.removeEventListener('agribook:research-updated', refresh);
  }, []);

  useEffect(() => {
    if (!running) return;
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = now - lastTick;
      lastTick = now;
      setElapsedMs((prev) => prev + delta);
    }, 100);
    return () => window.clearInterval(timer);
  }, [running]);

  const handleSaveTrial = (e: React.FormEvent) => {
    e.preventDefault();
    if (elapsedMs < 500) {
      notify.error(t('researchPage.timerTooShort'));
      return;
    }
    setRunning(false);
    saveBaselineTrial({
      task_type: taskType,
      entry_count: Math.max(1, Number(entryCount) || 1),
      duration_ms: Math.round(elapsedMs),
      errors_noted: Math.max(0, Number(errorsNoted) || 0)
    });
    setElapsedMs(0);
    setStore(readResearchStore());
    notify.success(t('researchPage.trialSavedToast'));
  };

  const handleDownloadServerResearch = async () => {
    setExportingServer(true);
    try {
      await downloadAnonymisedResearchExport();
      notify.success(t('researchPage.serverExportSuccess'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    } finally {
      setExportingServer(false);
    }
  };

  const avgDigitalMs =
    store.timings.length > 0
      ? Math.round(store.timings.reduce((s, x) => s + x.duration_ms, 0) / store.timings.length)
      : 0;

  const avgPaperPerEntryMs =
    store.baseline_trials.length > 0
      ? Math.round(
          store.baseline_trials.reduce((s, tr) => s + tr.duration_ms, 0) /
            Math.max(
              1,
              store.baseline_trials.reduce((s, tr) => s + tr.entry_count, 0)
            )
        )
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('researchPage.title')}
        subtitle={t('researchPage.subtitle')}
        breadcrumbs={[
          { label: t('nav.settings'), to: '/settings' },
          { label: t('researchPage.title') }
        ]}
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
              onClick={exportLocalResearchDataset}
            >
              {t('researchPage.exportLocalBtn')}
            </Button>
            {isOwner ? (
              <Button
                type="button"
                variant="primary"
                loading={exportingServer}
                leftIcon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleDownloadServerResearch()}
              >
                {t('researchPage.exportServerBtn')}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label={t('researchPage.recordedCountLabel')}
          value={formatNumber(store.recorded_entries_count)}
          delta={t('researchPage.recordedCountHint')}
        />
        <StatCard
          label={t('researchPage.avgDigitalLabel')}
          value={avgDigitalMs > 0 ? `${(avgDigitalMs / 1000).toFixed(1)}s` : '—'}
          delta={t('researchPage.avgDigitalHint', { count: store.timings.length })}
        />
        <StatCard
          label={t('researchPage.avgPaperLabel')}
          value={avgPaperPerEntryMs > 0 ? `${(avgPaperPerEntryMs / 1000).toFixed(1)}s` : '—'}
          delta={t('researchPage.avgPaperHint', { count: store.baseline_trials.length })}
        />
        <StatCard
          label={t('researchPage.susScoreLabel')}
          value={store.sus_submitted ? `${store.sus_submitted.sus_score} / 100` : '—'}
          delta={
            store.sus_submitted
              ? formatDateTime(store.sus_submitted.submitted_at, undefined, i18n.language)
              : t('researchPage.susPendingHint')
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title={t('researchPage.baselineTimerTitle')}
          subtitle={t('researchPage.baselineTimerHint')}
        >
          <div className="space-y-4">
            <div className="rounded-card border border-sand-200 bg-sand-50 p-5 text-center space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-ink-600">
                <Clock className="w-4 h-4 text-brand-700" aria-hidden="true" />
                {t('researchPage.stopwatchLabel')}
              </div>
              <div
                className="text-4xl font-bold tabular-nums text-ink-900 tracking-tight"
                aria-live="off"
              >
                {formatElapsed(elapsedMs)}
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {running ? (
                  <Button
                    type="button"
                    variant="secondary"
                    leftIcon={<Pause className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setRunning(false)}
                  >
                    {t('researchPage.pauseBtn')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    leftIcon={<Play className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setRunning(true)}
                  >
                    {t('researchPage.startBtn')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  leftIcon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => {
                    setRunning(false);
                    setElapsedMs(0);
                  }}
                >
                  {t('researchPage.resetTimerBtn')}
                </Button>
              </div>
            </div>

            <form onSubmit={handleSaveTrial} className="space-y-3">
              <Select
                label={t('researchPage.taskTypeLabel')}
                value={taskType}
                onChange={(e) => setTaskType(e.target.value as PaperBaselineTrial['task_type'])}
                options={[
                  {
                    value: 'monthly_reconciliation',
                    label: t('researchPage.taskMonthlyReconciliation')
                  },
                  {
                    value: 'expense_register',
                    label: t('researchPage.taskExpenseRegister')
                  },
                  {
                    value: 'worker_tally',
                    label: t('researchPage.taskWorkerTally')
                  }
                ]}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('researchPage.entryCountLabel')}
                  type="number"
                  min="1"
                  value={entryCount}
                  onChange={(e) => setEntryCount(e.target.value)}
                  required
                />
                <Input
                  label={t('researchPage.errorsNotedLabel')}
                  type="number"
                  min="0"
                  value={errorsNoted}
                  onChange={(e) => setErrorsNoted(e.target.value)}
                  required
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                disabled={elapsedMs < 500}
              >
                {t('researchPage.saveTrialBtn')}
              </Button>
            </form>
          </div>
        </SectionCard>

        <SectionCard
          title={t('researchPage.susCardTitle')}
          subtitle={t('researchPage.susCardHint')}
          action={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<ClipboardCheck className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setSusOpen(true)}
            >
              {t('researchPage.openSusBtn')}
            </Button>
          }
        >
          {store.baseline_trials.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-6 h-6" aria-hidden="true" />}
              title={t('researchPage.noTrialsTitle')}
              hint={t('researchPage.noTrialsDesc')}
            />
          ) : (
            <div className="space-y-2.5">
              {store.baseline_trials.slice(0, 8).map((trial) => (
                <div
                  key={trial.id}
                  className="rounded-[12px] border border-sand-200 bg-surface p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink-900">
                      {trial.task_type === 'monthly_reconciliation'
                        ? t('researchPage.taskMonthlyReconciliation')
                        : trial.task_type === 'expense_register'
                          ? t('researchPage.taskExpenseRegister')
                          : t('researchPage.taskWorkerTally')}
                    </div>
                    <div className="text-xs text-ink-500">
                      {formatDateTime(trial.recorded_at, undefined, i18n.language)} •{' '}
                      {t('researchPage.trialMeta', {
                        entries: trial.entry_count,
                        errors: trial.errors_noted
                      })}
                    </div>
                  </div>
                  <Badge tone="neutral">{formatElapsed(trial.duration_ms)}</Badge>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <SusSurveyModal
        open={susOpen}
        onClose={() => {
          setSusOpen(false);
          setStore(readResearchStore());
        }}
      />
    </div>
  );
}
