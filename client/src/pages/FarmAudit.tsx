import React, { useMemo, useState } from 'react';
import { Download, FileSearch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFarmUsers } from '../api/authUsers';
import { downloadFarmAuditCsv, useFarmAudit, type FarmAuditRow } from '../api/farms';
import { formatDateTime } from '../lib/format';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  DateField,
  EmptyState,
  Input,
  Select,
  Sheet,
  Table,
  notify,
  type TableColumn
} from '../components/ui';
import { extractNormalizedError } from '../stores/authStore';

export default function FarmAudit() {
  const { t } = useTranslation();

  const [entity, setEntity] = useState('');
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exporting, setExporting] = useState(false);
  const [selectedRow, setSelectedRow] = useState<FarmAuditRow | null>(null);

  const { data: farmUsers = [] } = useFarmUsers();

  const filters = useMemo(
    () => ({
      user_id: userId || undefined,
      entity: entity || undefined,
      action: action.trim() || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined
    }),
    [userId, entity, action, dateFrom, dateTo]
  );

  const { data: rowsResp, isLoading } = useFarmAudit(filters);
  const rows = rowsResp?.data ?? [];

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await downloadFarmAuditCsv(filters);
      notify.success(t('farmAuditPage.exportedToast'));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo<TableColumn<FarmAuditRow>[]>(
    () => [
      {
        key: 'created_at',
        header: t('adminApp.auditCols.time'),
        render: (r) => (
          <span className="text-xs tabular-nums whitespace-nowrap">
            {formatDateTime(r.created_at)}
          </span>
        )
      },
      {
        key: 'user',
        header: t('adminApp.auditCols.user'),
        render: (r) => (
          <div className="text-xs space-y-0.5">
            <div className="font-medium text-ink-900">{r.user_name ?? r.user_id ?? 'System'}</div>
            {r.impersonator_name ? (
              <Badge tone="warning">Support: {r.impersonator_name}</Badge>
            ) : null}
          </div>
        )
      },
      {
        key: 'action',
        header: t('adminApp.auditCols.action'),
        render: (r) => <span className="font-mono text-xs">{r.action}</span>
      },
      {
        key: 'entity',
        header: t('adminApp.auditCols.entity'),
        render: (r) => (
          <div className="text-xs">
            <Badge tone="neutral">{r.entity}</Badge>
            {r.entity_id ? (
              <div className="text-ink-500 font-mono mt-0.5">{r.entity_id}</div>
            ) : null}
          </div>
        )
      },
      {
        key: 'diff',
        header: '',
        align: 'right',
        render: (r) => (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSelectedRow(r)}
            className="min-h-[36px] px-2.5 text-xs"
          >
            {t('adminApp.viewDiffBtn')}
          </Button>
        )
      }
    ],
    [t]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('farmAuditPage.title')}
        subtitle={t('farmAuditPage.subtitle')}
        action={
          <Button
            variant="secondary"
            size="sm"
            loading={exporting}
            leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void handleExportCsv()}
          >
            {t('farmAuditPage.exportCsvBtn')}
          </Button>
        }
      />

      <Card className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <Select
          label={t('farmAuditPage.actorFilter')}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          options={[
            { value: '', label: t('farmAuditPage.allActors') },
            ...farmUsers.map((u) => ({ value: u.id, label: `${u.name} (${u.role})` }))
          ]}
        />
        <Select
          label={t('farmAuditPage.entityFilter')}
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          options={[
            { value: '', label: t('requests.allEntities') },
            { value: 'expenses', label: 'expenses' },
            { value: 'sales', label: 'sales' },
            { value: 'attendance', label: 'attendance' },
            { value: 'partnerships', label: 'partnerships' },
            { value: 'worker_payments', label: 'worker_payments' },
            { value: 'worker_advances', label: 'worker_advances' },
            { value: 'crop_cycles', label: 'crop_cycles' },
            { value: 'change_requests', label: 'change_requests' },
            { value: 'period_locks', label: 'period_locks' },
            { value: 'users', label: 'users' },
            { value: 'farms', label: 'farms' }
          ]}
        />
        <Input
          label={t('adminApp.auditCols.action')}
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder="CREATE, RESET_PIN, SETTLE..."
        />
        <DateField label={t('workerStatement.fromDate')} value={dateFrom} onChange={setDateFrom} />
        <DateField label={t('workerStatement.toDate')} value={dateTo} onChange={setDateTo} />
      </Card>

      {isLoading ? (
        <Card className="h-64 animate-pulse bg-sand-100" />
      ) : !rows || rows.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="w-6 h-6" aria-hidden="true" />}
          title={t('farmAuditPage.emptyTitle')}
          hint={t('farmAuditPage.emptyHint')}
        />
      ) : (
        <Table columns={columns} rows={rows} rowKey={(r) => r.id} />
      )}

      <Sheet
        open={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        title={selectedRow ? `${selectedRow.action} • ${selectedRow.entity}` : ''}
      >
        {selectedRow ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded bg-sand-50 border border-sand-200 p-3">
              <div>
                <div className="text-ink-500">{t('adminApp.auditCols.user')}</div>
                <div className="font-semibold">
                  {selectedRow.user_name ?? selectedRow.user_id ?? '—'}
                </div>
              </div>
              <div>
                <div className="text-ink-500">IP</div>
                <div className="font-mono">{selectedRow.ip || '—'}</div>
              </div>
              <div className="col-span-2">
                <div className="text-ink-500">Entity ID</div>
                <div className="font-mono">{selectedRow.entity_id ?? '—'}</div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-ink-700 mb-1">Before</div>
              <pre className="rounded bg-sand-50 border border-sand-200 p-3 overflow-x-auto">
                {JSON.stringify(selectedRow.before, null, 2)}
              </pre>
            </div>
            <div>
              <div className="font-semibold text-ink-700 mb-1">After</div>
              <pre className="rounded bg-sand-50 border border-sand-200 p-3 overflow-x-auto">
                {JSON.stringify(selectedRow.after, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
