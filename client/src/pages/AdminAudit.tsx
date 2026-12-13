import React, { useMemo, useState } from 'react';
import { Download, FileSearch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  downloadAdminAuditCsv,
  useAdminAudit,
  useAdminFarms,
  type AdminAuditRow
} from '../api/admin';
import { formatDateTime } from '../lib/format';
import { extractNormalizedError } from '../stores/authStore';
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

export default function AdminAudit() {
  const { t } = useTranslation();

  const [farmId, setFarmId] = useState('');
  const [userId, setUserId] = useState('');
  const [entity, setEntity] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exporting, setExporting] = useState(false);
  const [selectedRow, setSelectedRow] = useState<AdminAuditRow | null>(null);

  const filters = useMemo(
    () => ({
      farm_id: farmId || undefined,
      user_id: userId.trim() || undefined,
      entity: entity || undefined,
      search: search.trim() || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined
    }),
    [farmId, userId, entity, search, dateFrom, dateTo]
  );

  const { data: farmsResp } = useAdminFarms({ status: 'all' });
  const { data: rows, isLoading } = useAdminAudit(filters);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await downloadAdminAuditCsv(filters);
      notify.success(t('farmAuditPage.exportedToast'));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo<TableColumn<AdminAuditRow>[]>(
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
        key: 'farm',
        header: t('adminApp.cols.farmName'),
        render: (r) => r.farm_name ?? 'Global'
      },
      {
        key: 'user',
        header: t('adminApp.auditCols.user'),
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-ink-900">{r.user_name ?? r.user_id ?? 'System'}</div>
            {r.impersonator_name ? (
              <Badge tone="warning">Impersonated by {r.impersonator_name}</Badge>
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
            className="min-h-[32px] px-2.5 text-xs"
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink-900">{t('adminApp.nav.audit')}</h1>
          <p className="text-xs text-ink-500">{t('adminApp.auditSubtitle')}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={exporting}
          leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
          onClick={() => void handleExportCsv()}
        >
          {t('farmAuditPage.exportCsvBtn')}
        </Button>
      </div>

      <Card className="p-3 grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
        <Select
          label={t('adminApp.cols.farmName')}
          value={farmId}
          onChange={(e) => setFarmId(e.target.value)}
          options={[
            { value: '', label: t('adminApp.allFarms') },
            ...(farmsResp?.data ?? []).map((f) => ({ value: f.id, label: f.name }))
          ]}
        />
        <Input
          label={t('adminApp.auditUserFilter')}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          placeholder="User ID..."
        />
        <Select
          label={t('adminApp.auditCols.entity')}
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          options={[
            { value: '', label: t('requests.allEntities') },
            { value: 'expenses', label: 'expenses' },
            { value: 'sales', label: 'sales' },
            { value: 'change_requests', label: 'change_requests' },
            { value: 'attendance', label: 'attendance' },
            { value: 'farms', label: 'farms' },
            { value: 'users', label: 'users' }
          ]}
        />
        <Input
          label={t('adminApp.auditEntityIdSearch')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Expense / Record ID..."
        />
        <DateField label={t('workerStatement.fromDate')} value={dateFrom} onChange={setDateFrom} />
        <DateField label={t('workerStatement.toDate')} value={dateTo} onChange={setDateTo} />
      </Card>

      {isLoading ? (
        <Card className="h-64 animate-pulse bg-sand-100" />
      ) : !rows || rows.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="w-6 h-6" aria-hidden="true" />}
          title={t('adminApp.auditEmptyTitle')}
          hint={t('adminApp.auditEmptyHint')}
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
                <div className="text-ink-500">User</div>
                <div className="font-semibold">{selectedRow.user_name ?? selectedRow.user_id ?? '—'}</div>
              </div>
              <div>
                <div className="text-ink-500">Impersonated By</div>
                <div className="font-semibold">
                  {selectedRow.impersonator_name ?? selectedRow.impersonated_by ?? '—'}
                </div>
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
