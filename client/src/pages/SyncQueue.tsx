import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  SectionCard,
  notify
} from '../components/ui';
import { formatINR } from '../lib/money';
import {
  removeOutboxItem,
  updateOutboxItem,
  type OutboxEntry
} from '../lib/offlineOutbox';
import { resolveExpenseConflictApi } from '../api/expensesAndLedger';
import { SyncStatusBadge } from '../components/domain/SyncStatusBadge';
import { OUTBOX_WARN_THRESHOLD, deltaSync, replayOutbox } from '../lib/syncEngine';
import { useOfflineStore } from '../stores/offlineStore';

function describeOutboxEntity(entry: OutboxEntry): string {
  if (entry.url.includes('/expenses')) return 'Expense';
  if (entry.url.includes('/revenue') || entry.url.includes('/sales')) return 'Sale / Receipt';
  if (entry.url.includes('/attendance')) return 'Attendance';
  if (entry.url.includes('/payments')) return 'Worker Payment';
  if (entry.url.includes('/cycles')) return 'Crop Cycle';
  if (entry.url.includes('/plots')) return 'Plot';
  if (entry.url.includes('/requests')) return 'Partner Request';
  return entry.url;
}

function summarizeBody(body: Record<string, unknown> | null): string {
  if (!body) return '-';
  const parts: string[] = [];
  if (typeof body.amount_paise === 'number') {
    parts.push(formatINR(body.amount_paise));
  }
  if (typeof body.description === 'string' && body.description.trim()) {
    parts.push(body.description.trim());
  } else if (typeof body.buyer_name === 'string' && body.buyer_name.trim()) {
    parts.push(body.buyer_name.trim());
  } else if (typeof body.name === 'string' && body.name.trim()) {
    parts.push(body.name.trim());
  }
  if (typeof body.expense_date === 'string') parts.push(body.expense_date);
  if (typeof body.work_date === 'string') parts.push(body.work_date);
  if (typeof body.sale_date === 'string') parts.push(body.sale_date);
  return parts.length > 0 ? parts.join(' • ') : JSON.stringify(body).slice(0, 80);
}

export default function SyncQueue() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const isOnline = useOfflineStore((s) => s.isOnline);
  const items = useOfflineStore((s) => s.outboxItems);
  const isSyncing = useOfflineStore((s) => s.isSyncing);
  const lastSyncAt = useOfflineStore((s) => s.lastSyncAt);
  const refreshOutbox = useOfflineStore((s) => s.refreshOutbox);

  const [editEntry, setEditEntry] = useState<OutboxEntry | null>(null);
  const [editAmountRupees, setEditAmountRupees] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editJsonText, setEditJsonText] = useState('');
  const [discardTarget, setDiscardTarget] = useState<OutboxEntry | null>(null);

  const attentionItems = items.filter((i) => i.status === 'needs_attention');
  const pendingItems = items.filter((i) => i.status === 'pending');

  const handleSyncNow = async () => {
    const res = await replayOutbox(queryClient);
    await deltaSync(queryClient);
    if (res.synced > 0) {
      notify.success(t('offline.syncedMsg', { count: res.synced }));
    } else if (res.failedAttention > 0) {
      notify.error(t('offline.attentionAlertMsg', { count: res.failedAttention }));
    }
  };

  const handleRetryItem = async (item: OutboxEntry) => {
    await updateOutboxItem({ ...item, status: 'pending', nextRetryAt: 0 });
    await refreshOutbox();
    await replayOutbox(queryClient, { forceRetryIds: [item.id] });
  };

  const openFixModal = (item: OutboxEntry) => {
    setEditEntry(item);
    const amtPaise = typeof item.body?.amount_paise === 'number' ? item.body.amount_paise : null;
    setEditAmountRupees(amtPaise !== null ? String(amtPaise / 100) : '');
    setEditDescription(
      typeof item.body?.description === 'string' ? item.body.description : ''
    );
    setEditJsonText(JSON.stringify(item.body ?? {}, null, 2));
  };

  const handleSaveFixAndRetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEntry) return;
    try {
      let nextBody: Record<string, unknown> = editJsonText.trim()
        ? (JSON.parse(editJsonText) as Record<string, unknown>)
        : {};
      if (editAmountRupees.trim() && 'amount_paise' in (editEntry.body ?? {})) {
        const parsedRs = Number(editAmountRupees);
        if (Number.isFinite(parsedRs)) {
          nextBody = { ...nextBody, amount_paise: Math.round(parsedRs * 100) };
        }
      }
      if (editDescription.trim() && 'description' in (editEntry.body ?? {})) {
        nextBody = { ...nextBody, description: editDescription.trim() };
      }

      await updateOutboxItem({
        ...editEntry,
        body: nextBody,
        status: 'pending',
        lastError: null,
        errorCode: null,
        fieldErrors: {},
        serverConflict: null,
        nextRetryAt: 0
      });
      setEditEntry(null);
      await refreshOutbox();
      await replayOutbox(queryClient, { forceRetryIds: [editEntry.id] });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('offline.invalidJsonMsg'));
    }
  };

  const handleDiscardConfirm = async () => {
    if (!discardTarget) return;
    if (discardTarget.serverConflict && discardTarget.url.includes('/expenses/')) {
      const match = discardTarget.url.match(/\/expenses\/([a-f0-9]{24})/i);
      if (match?.[1]) {
        try {
          await resolveExpenseConflictApi(match[1], {
            resolution: 'keep_server',
            loser_payload: discardTarget.body ?? {},
            expected_updated_at:
              typeof discardTarget.body?.expected_updated_at === 'string'
                ? discardTarget.body.expected_updated_at
                : undefined,
            note: 'User chose Keep Server in Sync Issues'
          });
        } catch {
          // Best-effort audit record if offline/unavailable
        }
      }
    }
    await removeOutboxItem(discardTarget.id);
    setDiscardTarget(null);
    await refreshOutbox();
    await deltaSync(queryClient);
    notify.success(t('offline.discardedMsg'));
  };

  const handleKeepMineOverwrite = async (item: OutboxEntry) => {
    await updateOutboxItem({
      ...item,
      body: {
        ...(item.body ?? {}),
        force_overwrite: true,
        conflict_loser_snapshot: item.serverConflict ?? undefined
      },
      status: 'pending',
      lastError: null,
      errorCode: null,
      nextRetryAt: 0
    });
    await refreshOutbox();
    const res = await replayOutbox(queryClient, { forceRetryIds: [item.id] });
    if (res.synced > 0) {
      notify.success(t('offline.syncedMsg', { count: res.synced }));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('offline.syncTitle')}
        subtitle={t('offline.syncSubtitle')}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <Badge tone={isOnline ? 'success' : 'warning'}>
              {isOnline ? (
                <>
                  <Wifi className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
                  {t('offline.statusOnline')}
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
                  {t('offline.statusOffline')}
                </>
              )}
            </Badge>
            <Button
              variant="primary"
              size="sm"
              loading={isSyncing}
              disabled={!isOnline}
              leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleSyncNow()}
            >
              {t('offline.syncNowBtn')}
            </Button>
          </div>
        }
      />

      {lastSyncAt ? (
        <p className="text-xs text-ink-500">
          {t('offline.lastSyncedLabel')}:{' '}
          {new Date(lastSyncAt).toLocaleString(i18n.language === 'mr' ? 'mr-IN' : 'en-IN')}
        </p>
      ) : null}

      {items.length > OUTBOX_WARN_THRESHOLD ? (
        <Card className="border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-amber-950">
              {t('offline.overLimitTitle', { count: items.length, limit: OUTBOX_WARN_THRESHOLD })}
            </div>
            <p className="text-xs text-amber-900">
              {t('offline.overLimitBody', { count: items.length })}
            </p>
          </div>
        </Card>
      ) : null}

      {attentionItems.length > 0 ? (
        <SectionCard
          title={t('offline.attentionSectionTitle', { count: attentionItems.length })}
        >
          <div className="space-y-4">
            {attentionItems.map((item) => (
              <Card key={item.id} className="border-red-600/30 bg-red-50/40 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                      <span className="font-semibold text-ink-900">
                        {describeOutboxEntity(item)}
                      </span>
                      <SyncStatusBadge stateOverride="failed" compact />
                      <Badge tone="danger">{item.errorCode ?? 'ERROR'}</Badge>
                    </div>
                    <p className="text-sm font-medium text-red-700">{item.lastError}</p>
                    <div className="text-xs text-ink-600">
                      {summarizeBody(item.body)} •{' '}
                      {new Date(item.createdAt).toLocaleString(
                        i18n.language === 'mr' ? 'mr-IN' : 'en-IN'
                      )}
                    </div>
                  </div>
                </div>

                {item.serverConflict ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                    <div className="rounded border border-sand-200 bg-surface p-3 space-y-1">
                      <div className="text-xs font-semibold uppercase text-ink-500">
                        {t('offline.localVersionTitle')}
                      </div>
                      <pre className="text-xs text-ink-900 whitespace-pre-wrap break-all font-mono">
                        {JSON.stringify(item.body, null, 2)}
                      </pre>
                    </div>
                    <div className="rounded border border-brand-600/40 bg-brand-50/30 p-3 space-y-1">
                      <div className="text-xs font-semibold uppercase text-brand-700">
                        {t('offline.serverVersionTitle')}
                      </div>
                      <pre className="text-xs text-ink-900 whitespace-pre-wrap break-all font-mono">
                        {JSON.stringify(item.serverConflict, null, 2)}
                      </pre>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center gap-2 flex-wrap">
                  {item.serverConflict ? (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setDiscardTarget(item)}
                      >
                        {t('offline.keepServerBtn')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!isOnline || isSyncing}
                        onClick={() => void handleKeepMineOverwrite(item)}
                      >
                        {t('offline.keepMineBtn')}
                      </Button>
                    </>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!isOnline || isSyncing}
                    leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleRetryItem(item)}
                  >
                    {t('common.retry')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Edit3 className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => openFixModal(item)}
                  >
                    {t('offline.fixAndRetryBtn')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                    onClick={() => setDiscardTarget(item)}
                  >
                    {t('offline.discardBtn')}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </SectionCard>
      ) : null}

      <SectionCard title={t('offline.pendingSectionTitle', { count: pendingItems.length })}>
        {pendingItems.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="w-6 h-6 text-brand-700" aria-hidden="true" />}
            title={t('offline.emptyTitle')}
            hint={t('offline.emptyHint')}
          />
        ) : (
          <div className="divide-y divide-sand-200 border border-sand-200 rounded-card bg-surface">
            {pendingItems.map((item) => (
              <div
                key={item.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-sm text-ink-900">
                      {describeOutboxEntity(item)}
                    </span>
                    <SyncStatusBadge stateOverride="pending" compact />
                    <Badge tone="neutral">{item.method}</Badge>
                  </div>
                  <div className="text-sm text-ink-700 truncate">{summarizeBody(item.body)}</div>
                  <div className="text-xs text-ink-500">
                    {new Date(item.createdAt).toLocaleString(
                      i18n.language === 'mr' ? 'mr-IN' : 'en-IN'
                    )}
                    {item.attempts > 0 ? ` • ${t('offline.attemptsLabel', { count: item.attempts })}` : ''}
                    {item.lastError ? ` • ${item.lastError}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!isOnline || isSyncing}
                    leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleRetryItem(item)}
                  >
                    {t('common.retry')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDiscardTarget(item)}
                  >
                    {t('offline.discardBtn')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <Modal
        open={Boolean(editEntry)}
        onClose={() => setEditEntry(null)}
        title={t('offline.fixModalTitle')}
      >
        <form onSubmit={(e) => void handleSaveFixAndRetry(e)} className="space-y-4">
          {editEntry?.lastError ? (
            <p className="text-sm text-red-600 font-medium">{editEntry.lastError}</p>
          ) : null}

          {editEntry && 'amount_paise' in (editEntry.body ?? {}) ? (
            <Input
              label={t('expensesPage.amountLabel')}
              type="number"
              step="0.01"
              value={editAmountRupees}
              onChange={(e) => setEditAmountRupees(e.target.value)}
            />
          ) : null}

          {editEntry && 'description' in (editEntry.body ?? {}) ? (
            <Input
              label={t('expensesPage.descriptionLabel')}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
            />
          ) : null}

          <div className="space-y-1">
            <label className="block text-sm font-medium text-ink-700" htmlFor="sync-json-edit">
              {t('offline.rawPayloadLabel')}
            </label>
            <textarea
              id="sync-json-edit"
              rows={6}
              value={editJsonText}
              onChange={(e) => setEditJsonText(e.target.value)}
              className="w-full rounded border border-sand-200 bg-surface p-2.5 text-xs font-mono text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditEntry(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary">
              {t('offline.fixAndRetryBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(discardTarget)}
        onClose={() => setDiscardTarget(null)}
        onConfirm={() => void handleDiscardConfirm()}
        title={t('offline.discardConfirmTitle')}
        consequence={t('offline.discardConfirmBody')}
        confirmLabel={t('offline.discardBtn')}
        destructive
      />
    </div>
  );
}
