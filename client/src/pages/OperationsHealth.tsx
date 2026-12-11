import React from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock, Database, FileText, RefreshCw, Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFarmOperationsHealth, type JobStatusSummaryItem } from '../api/farms';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionCard,
  StatCard,
  Table,
  type TableColumn
} from '../components/ui';

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${seconds % 60}s`;
}

export default function OperationsHealth() {
  const { t, i18n } = useTranslation();
  const { data, isLoading, isError, refetch, isFetching } = useFarmOperationsHealth();

  const jobColumns: TableColumn<JobStatusSummaryItem>[] = [
    {
      key: 'job',
      header: t('operationsPage.colJob'),
      render: (row) => (
        <span className="font-mono text-xs sm:text-sm font-semibold text-ink-900">{row.job}</span>
      )
    },
    {
      key: 'last_status',
      header: t('operationsPage.colStatus'),
      render: (row) => {
        const tone =
          row.last_status === 'succeeded'
            ? ('success' as const)
            : row.last_status === 'failed'
              ? ('danger' as const)
              : row.last_status === 'running' || row.last_status === 'queued'
                ? ('warning' as const)
                : ('neutral' as const);
        return <Badge tone={tone}>{row.last_status}</Badge>;
      }
    },
    {
      key: 'last_run_at',
      header: t('operationsPage.colLastRun'),
      render: (row) =>
        row.last_run_at ? (
          <span className="tabular-nums text-xs sm:text-sm">
            {new Date(row.last_run_at).toLocaleString(i18n.language === 'mr' ? 'mr-IN' : 'en-IN')}
          </span>
        ) : (
          <span className="text-ink-400">{t('operationsPage.neverRun')}</span>
        )
    },
    {
      key: 'duration_ms',
      header: t('operationsPage.colDuration'),
      align: 'right',
      render: (row) => <span className="tabular-nums">{formatDuration(row.duration_ms)}</span>
    },
    {
      key: 'error',
      header: t('operationsPage.colNotes'),
      render: (row) =>
        row.error ? (
          <span className="text-xs text-red-600">{row.error}</span>
        ) : row.summary ? (
          <span className="text-xs font-mono text-ink-500 truncate max-w-[260px] inline-block">
            {JSON.stringify(row.summary)}
          </span>
        ) : (
          <span className="text-ink-400">—</span>
        )
    }
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('operationsPage.title')}
        subtitle={t('operationsPage.subtitle')}
        action={
          <Button
            variant="secondary"
            size="sm"
            loading={isFetching}
            leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void refetch()}
          >
            {t('common.retry')}
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx} className="h-28 animate-pulse bg-sand-100" />
          ))}
        </div>
      ) : isError || !data ? (
        <Card className="py-8 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label={t('operationsPage.dbStatusLabel')}
              value={
                data.db_connected
                  ? t('operationsPage.dbConnected')
                  : t('operationsPage.dbDisconnected')
              }
              icon={<Database className="w-5 h-5" aria-hidden="true" />}
              tone={data.db_connected ? 'success' : 'danger'}
            />
            <StatCard
              label={t('operationsPage.dbLatencyLabel')}
              value={data.db_latency_ms !== null ? `${data.db_latency_ms} ms` : '—'}
              icon={<Activity className="w-5 h-5" aria-hidden="true" />}
              tone="neutral"
            />
            <StatCard
              label={t('operationsPage.uptimeLabel')}
              value={formatUptime(data.uptime_seconds)}
              delta={`v${data.version}`}
              icon={<Server className="w-5 h-5" aria-hidden="true" />}
              tone="neutral"
            />
            <StatCard
              label={t('operationsPage.logRetentionLabel')}
              value={`${data.log_retention.retention_days}d`}
              delta={`${data.log_retention.file_count} files (${data.log_retention.active_file})`}
              icon={<FileText className="w-5 h-5" aria-hidden="true" />}
              tone="neutral"
            />
          </div>

          <SectionCard
            title={t('operationsPage.jobsTitle', { count: data.jobs.length })}
            subtitle={t('operationsPage.jobsSubtitle')}
          >
            <Table
              columns={jobColumns}
              rows={data.jobs}
              rowKey={(row) => row.job}
            />
          </SectionCard>

          <SectionCard
            title={t('operationsPage.errorsTitle')}
            subtitle={t('operationsPage.errorsSubtitle')}
          >
            {data.recent_errors.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-6 h-6 text-brand-700" aria-hidden="true" />}
                title={t('operationsPage.noErrorsTitle')}
                hint={t('operationsPage.noErrorsHint')}
              />
            ) : (
              <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-surface">
                {data.recent_errors.map((err, idx) => (
                  <div key={`${err.source}-${err.time}-${idx}`} className="p-3.5 flex items-start gap-3">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        err.level === 'error' ? 'text-red-600' : 'text-amber-600'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge tone={err.level === 'error' ? 'danger' : 'warning'}>
                          {err.source}
                        </Badge>
                        <span className="text-xs text-ink-500 tabular-nums inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {new Date(err.time).toLocaleString(
                            i18n.language === 'mr' ? 'mr-IN' : 'en-IN'
                          )}
                        </span>
                      </div>
                      <p className="text-sm text-ink-900 break-words">{err.message}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
