import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Filter,
  Image as ImageIcon,
  Plus,
  ReceiptIndianRupee,
  RotateCcw,
  Trash2,
  XCircle
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useAttachExpensePhoto,
  useCommitExpenseCsvImport,
  useConfirmPendingExpense,
  useDismissExpenseAnomaly,
  useExpenses,
  usePreviewExpenseCsvImport,
  useRejectPendingExpense,
  useReverseExpense,
  useVoidExpense,
  type CsvImportPreviewResult,
  type ExpenseFilterParams,
  type ExpenseItem
} from '../../api/expensesAndLedger';
import { uploadCompressedPhotoBlob } from '../../api/uploads';
import { getQueuedPhoto } from '../../lib/offlineOutbox';
import { useSplitRuleTemplate } from '../../api/partnerships';
import { useCycles } from '../../api/plotsAndCycles';
import { useCapability } from '../../hooks/useCapability';
import { formatDate } from '../../lib/format';
import { pickLocalizedName } from '../../lib/localizedNames';
import { formatINR } from '../../lib/money';
import { useSeasonFilter } from '../../lib/season';
import { useAuthStore } from '../../stores/authStore';
import { useOfflineStore, type FailedPhotoUpload } from '../../stores/offlineStore';
import {
  AuthImage,
  Badge,
  Button,
  Card,
  Checkbox,
  DateField,
  EmptyState,
  Input,
  Modal,
  SectionCard,
  Select,
  Sheet,
  SwipeableRow,
  Textarea,
  VoiceMicButton,
  notify
} from '../ui';
import { SyncStatusBadge } from './SyncStatusBadge';
import { ExpenseEntrySheet } from './ExpenseEntrySheet';

export interface CycleExpensesSectionProps {
  cycleId?: string;
  cropYear?: number | null;
  hasPartnership?: boolean;
  isSettled?: boolean;
}

export function CycleExpensesSection({
  cycleId,
  cropYear = null,
  hasPartnership = false,
  isSettled = false
}: CycleExpensesSectionProps) {
  const { t, i18n } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const { season } = useSeasonFilter();
  const canWrite = useCapability('expense.write');
  const canVoid = useCapability('expense.void');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [appliedFilters, setAppliedFilters] = useState<ExpenseFilterParams>({});
  const [draftFilters, setDraftFilters] = useState<ExpenseFilterParams>({});
  const [showVoided, setShowVoided] = useState(false);

  const [entryOpen, setEntryOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);

  const [voidTarget, setVoidTarget] = useState<ExpenseItem | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidReasonError, setVoidReasonError] = useState('');

  const [reverseTarget, setReverseTarget] = useState<ExpenseItem | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [rejectTarget, setRejectTarget] = useState<ExpenseItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [csvOpen, setCsvOpen] = useState(false);
  const [csvCycleId, setCsvCycleId] = useState(cycleId ?? '');
  const [csvText, setCsvText] = useState(
    'date,category,amount,paid_by,note\n2026-06-15,Fertiliser,1200,farmer,Sample entry'
  );
  const [csvPreview, setCsvPreview] = useState<CsvImportPreviewResult | null>(null);

  const queryFilters = useMemo<ExpenseFilterParams>(
    () => ({
      ...appliedFilters,
      ...(cycleId ? { cycle_id: cycleId } : {}),
      ...(cropYear !== null ? { crop_year: cropYear } : {}),
      status: showVoided ? 'all' : undefined
    }),
    [appliedFilters, cycleId, cropYear, showVoided]
  );

  const { data: expenses, isLoading, isError, refetch } = useExpenses(queryFilters);
  const { data: categories } = useSplitRuleTemplate();
  const { data: cycles } = useCycles(season);
  const voidMutation = useVoidExpense();
  const reverseMutation = useReverseExpense();
  const confirmMutation = useConfirmPendingExpense();
  const rejectMutation = useRejectPendingExpense();
  const previewCsvMutation = usePreviewExpenseCsvImport();
  const commitCsvMutation = useCommitExpenseCsvImport();
  const attachPhotoMutation = useAttachExpensePhoto();
  const dismissAnomalyMutation = useDismissExpenseAnomaly();
  const outboxItems = useOfflineStore((s) => s.outboxItems);
  const failedPhotoUploads = useOfflineStore((s) => s.failedPhotoUploads);
  const clearFailedPhotoUpload = useOfflineStore((s) => s.clearFailedPhotoUpload);

  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<ExpenseItem | null>(null);
  const [retryingPhotoId, setRetryingPhotoId] = useState<string | null>(null);
  const [openAnomalyTooltipId, setOpenAnomalyTooltipId] = useState<string | null>(null);
  const [hoveredAnomalyTooltipId, setHoveredAnomalyTooltipId] = useState<string | null>(null);
  const [dismissTarget, setDismissTarget] = useState<ExpenseItem | null>(null);
  const [dismissReason, setDismissReason] = useState('');
  const isOwnerOrAdmin = currentUser?.role === 'owner' || currentUser?.role === 'superadmin';

  const findFailedPhoto = (exp: ExpenseItem): FailedPhotoUpload | null => {
    if (failedPhotoUploads[exp.id]) return failedPhotoUploads[exp.id]!;
    if (exp.client_uuid) {
      for (const entry of Object.values(failedPhotoUploads)) {
        if (entry.clientUuid === exp.client_uuid) return entry;
      }
    }
    return null;
  };

  const handleRetryFailedPhoto = async (exp: ExpenseItem, failed: FailedPhotoUpload) => {
    setRetryingPhotoId(exp.id);
    try {
      const queued = await getQueuedPhoto(failed.photoQueueId);
      if (!queued) {
        clearFailedPhotoUpload(exp.id, exp.client_uuid ?? undefined);
        notify.error(t('expensesPage.photoTooLargeToProcess'));
        return;
      }
      const uploaded = await uploadCompressedPhotoBlob(queued.blob, 'bill', {
        requireOnline: true
      });
      await attachPhotoMutation.mutateAsync({
        expenseId: exp.id,
        cycleId: exp.cycle_id,
        bill_photo_url: uploaded.url,
        bill_photo_key: uploaded.key
      });
      clearFailedPhotoUpload(exp.id, exp.client_uuid ?? undefined);
      setDetailTarget((prev) =>
        prev && prev.id === exp.id
          ? { ...prev, bill_photo_url: uploaded.url, bill_photo_key: uploaded.key }
          : prev
      );
      notify.success(t('expensesPage.photoRetrySuccess'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    } finally {
      setRetryingPhotoId(null);
    }
  };

  const offlineQueuedExpenses = useMemo(() => {
    const existingClientUuids = new Set((expenses ?? []).map((e) => e.client_uuid).filter(Boolean));
    return outboxItems.filter((item) => {
      if (item.method !== 'POST' || !item.url.includes('/expenses')) return false;
      if (item.url.includes('/void') || item.url.includes('/reverse') || item.url.includes('/import') || item.url.includes('/conflict')) {
        return false;
      }
      if (existingClientUuids.has(item.client_uuid)) return false;
      if (cycleId && item.body?.cycle_id && item.body.cycle_id !== cycleId) return false;
      return true;
    });
  }, [outboxItems, expenses, cycleId]);

  const scheduleUndoVoidDraft = (exp: ExpenseItem) => {
    setPendingDeleteIds((prev) => (prev.includes(exp.id) ? prev : [...prev, exp.id]));
    const timer = window.setTimeout(() => {
      void voidMutation
        .mutateAsync({ id: exp.id, reason: 'Deleted by user' })
        .catch((err) => {
          setPendingDeleteIds((prev) => prev.filter((id) => id !== exp.id));
          notify.error(err instanceof Error ? err.message : t('plots.loadError'));
        });
    }, 5000);

    notify.undo(
      t('expensesPage.deletedUndoToast', { amount: formatINR(exp.amount_paise) }),
      t('common.undo'),
      () => {
        window.clearTimeout(timer);
        setPendingDeleteIds((prev) => prev.filter((id) => id !== exp.id));
        notify.info(t('expensesPage.deleteUndoneMsg'));
      },
      5000
    );
  };

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, { dateKey: string; items: ExpenseItem[]; totalPaise: number }>();
    for (const item of expenses ?? []) {
      if (pendingDeleteIds.includes(item.id)) continue;
      const dateKey = item.expense_date.slice(0, 10);
      const bucket = groups.get(dateKey) ?? { dateKey, items: [], totalPaise: 0 };
      bucket.items.push(item);
      if (item.status !== 'void' && item.status !== 'pending') {
        bucket.totalPaise += item.amount_paise;
      }
      groups.set(dateKey, bucket);
    }
    return Array.from(groups.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [expenses, pendingDeleteIds]);

  const handleOpenFilters = () => {
    setDraftFilters(appliedFilters);
    setFiltersOpen(true);
  };

  const handleVoidConfirm = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      setVoidReasonError(t('expensesPage.voidReasonRequired'));
      return;
    }
    try {
      await voidMutation.mutateAsync({ id: voidTarget.id, reason: voidReason.trim() });
      notify.success(t('expensesPage.voidedMsg'));
      setVoidTarget(null);
      setVoidReason('');
      setVoidReasonError('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleReverseConfirm = async () => {
    if (!reverseTarget || !reverseReason.trim()) return;
    try {
      await reverseMutation.mutateAsync({ id: reverseTarget.id, reason: reverseReason.trim() });
      notify.success(t('expensesPage.reversedMsg'));
      setReverseTarget(null);
      setReverseReason('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleDismissAnomaly = async () => {
    if (!dismissTarget || !dismissReason.trim()) return;
    try {
      await dismissAnomalyMutation.mutateAsync({
        expenseId: dismissTarget.id,
        cycleId: dismissTarget.cycle_id,
        reason: dismissReason.trim()
      });
      notify.success(t('expensesPage.dismissAnomalySuccess'));
      if (detailTarget?.id === dismissTarget.id) {
        setDetailTarget({ ...detailTarget, anomaly: null });
      }
      setDismissTarget(null);
      setDismissReason('');
      setOpenAnomalyTooltipId(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleConfirmPending = async (exp: ExpenseItem) => {
    try {
      await confirmMutation.mutateAsync(exp.id);
      notify.success(t('expensesPage.expenseConfirmedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleRejectPending = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    try {
      await rejectMutation.mutateAsync({ id: rejectTarget.id, reason: rejectReason.trim() });
      notify.success(t('expensesPage.expenseRejectedMsg'));
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleCsvPreview = async () => {
    const targetCycleId = cycleId || csvCycleId || cycles?.[0]?.id || '';
    if (!targetCycleId || !csvText.trim()) return;
    try {
      const res = await previewCsvMutation.mutateAsync({
        cycle_id: targetCycleId,
        csv_text: csvText
      });
      setCsvPreview(res);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleCsvCommit = async () => {
    const targetCycleId = cycleId || csvCycleId || cycles?.[0]?.id || '';
    if (!targetCycleId || !csvPreview?.valid) return;
    try {
      const res = await commitCsvMutation.mutateAsync({
        cycle_id: targetCycleId,
        csv_text: csvText
      });
      notify.success(
        t('expensesPage.importCsvSuccess', {
          count: res.imported_count,
          amount: formatINR(res.total_paise)
        })
      );
      setCsvOpen(false);
      setCsvPreview(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const canCurrentUserConfirmPending = (exp: ExpenseItem): boolean => {
    if (exp.status !== 'pending') return false;
    if (currentUser?.role === 'superadmin') return true;
    if (currentUser?.role === 'owner' && exp.pending_confirmer_role === 'owner') return true;
    if (currentUser?.role === 'partner' && exp.pending_confirmer_role === 'partner') return true;
    return false;
  };

  const payerOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const exp of expenses ?? []) {
      if (exp.paid_by_user_id && exp.payer_name) {
        seen.set(exp.paid_by_user_id, exp.payer_name);
      }
    }
    return Array.from(seen.entries()).map(([value, label]) => ({ value, label }));
  }, [expenses]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Filter className="w-4 h-4" aria-hidden="true" />}
            onClick={handleOpenFilters}
          >
            {t('expensesPage.filtersTitle')}
          </Button>
          <Checkbox
            checked={showVoided}
            onChange={setShowVoided}
            label={t('expensesPage.includeVoided')}
          />
        </div>

        {canWrite && !isSettled ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              leftIcon={<FileSpreadsheet className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                setCsvCycleId(cycleId || cycles?.[0]?.id || '');
                setCsvPreview(null);
                setCsvOpen(true);
              }}
            >
              {t('expensesPage.importCsvBtn')}
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                setEditingExpense(null);
                setEntryOpen(true);
              }}
            >
              {t('expensesPage.addExpense')}
            </Button>
          </div>
        ) : null}
      </div>

      {offlineQueuedExpenses.length > 0 ? (
        <SectionCard title={t('offline.pendingSectionTitle', { count: offlineQueuedExpenses.length })}>
          <div className="divide-y divide-sand-200">
            {offlineQueuedExpenses.map((item) => {
              const amountPaise =
                typeof item.body?.amount_paise === 'number' ? item.body.amount_paise : 0;
              const desc =
                typeof item.body?.description === 'string' && item.body.description
                  ? item.body.description
                  : t('quickAdd.expenseTitle');
              const billPhoto =
                typeof item.body?.bill_photo_url === 'string' ? item.body.bill_photo_url : '';
              return (
                <div
                  key={item.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-ink-900">{desc}</span>
                      <SyncStatusBadge
                        clientUuid={item.client_uuid}
                        stateOverride={item.status === 'needs_attention' ? 'failed' : 'pending'}
                      />
                    </div>
                    {billPhoto ? (
                      <button
                        type="button"
                        onClick={() => setPhotoPreviewUrl(billPhoto)}
                        className="inline-flex items-center gap-1.5 text-xs text-brand-700 font-medium underline"
                      >
                        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('expensesPage.viewBillPhoto')}</span>
                      </button>
                    ) : null}
                  </div>
                  <span className="text-base font-bold tabular-nums text-ink-900 shrink-0">
                    {formatINR(amountPaise)}
                  </span>
                </div>
              );
            })}
          </div>
        </SectionCard>
      ) : null}

      {isLoading ? (
        <Card className="h-48 animate-pulse bg-sand-100" />
      ) : isError ? (
        <Card className="py-8 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : groupedByDate.length === 0 ? (
        <SectionCard title={t('expensesPage.title')}>
          <EmptyState
            icon={<ReceiptIndianRupee className="w-6 h-6" aria-hidden="true" />}
            title={t('expensesPage.emptyTitle')}
            hint={t('expensesPage.emptyHint')}
            action={
              canWrite && !isSettled ? (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => {
                    setEditingExpense(null);
                    setEntryOpen(true);
                  }}
                >
                  {t('expensesPage.addExpense')}
                </Button>
              ) : undefined
            }
          />
        </SectionCard>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map((group) => (
            <SectionCard
              key={group.dateKey}
              title={formatDate(`${group.dateKey}T00:00:00Z`, {
                day: '2-digit',
                month: 'short',
                year: 'numeric'
              })}
              action={
                <span className="text-sm font-bold text-ink-900 tabular-nums">
                  {t('expensesPage.dayTotal')}: {formatINR(group.totalPaise)}
                </span>
              }
            >
              <div className="divide-y divide-sand-200">
                {group.items.map((exp) => {
                  const isVoid = exp.status === 'void';
                  const isReversed = exp.status === 'reversed';
                  const isPendingConfirm = exp.status === 'pending';
                  const isPosted = exp.status === 'posted';
                  const catLabel = pickLocalizedName(
                    exp.category_names,
                    i18n.language,
                    exp.category_name ?? 'Expense'
                  );

                  const canEditDraft = canWrite && exp.status === 'draft' && !isSettled;
                  const canDeleteDraft = canVoid && exp.status === 'draft' && !isSettled;
                  const canReversePosted = canVoid && isPosted && !exp.is_reversal && !isSettled;
                  const failedPhoto = findFailedPhoto(exp);

                  return (
                    <SwipeableRow
                      key={exp.id}
                      disabled={isVoid || isSettled || (!canEditDraft && !canDeleteDraft && !canReversePosted)}
                      editLabel={t('expensesPage.editAction')}
                      deleteLabel={
                        canReversePosted ? t('expensesPage.reverseAction') : t('expensesPage.voidAction')
                      }
                      onEdit={
                        canEditDraft
                          ? () => {
                              setEditingExpense(exp);
                              setEntryOpen(true);
                            }
                          : undefined
                      }
                      onDelete={
                        canDeleteDraft
                          ? () => scheduleUndoVoidDraft(exp)
                          : canReversePosted
                            ? () => {
                                setReverseTarget(exp);
                                setReverseReason('');
                              }
                            : undefined
                      }
                    >
                    <div className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(exp)}
                            className={`text-left text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 rounded ${
                              isVoid || isReversed ? 'line-through text-ink-500' : 'text-ink-900'
                            }`}
                          >
                            {exp.description || catLabel}
                          </button>
                          <Badge tone="neutral">{catLabel}</Badge>
                          <SyncStatusBadge recordId={exp.id} clientUuid={exp.client_uuid} compact />
                          {isPendingConfirm ? (
                            <Badge tone="warning">{t('expensesPage.pendingConfirmBadge')}</Badge>
                          ) : null}
                          {isReversed ? (
                            <Badge tone="warning">{t('expensesPage.reversedBadge')}</Badge>
                          ) : null}
                          {exp.is_reversal ? (
                            <Badge tone="danger">{t('expensesPage.reversalEntryBadge')}</Badge>
                          ) : null}
                          {isVoid ? (
                            <Badge tone="danger">{t('expensesPage.voidBadge')}</Badge>
                          ) : null}
                          {exp.anomaly ? (
                            <div
                              className="inline-flex flex-col items-start max-w-full"
                              onMouseLeave={() =>
                                setHoveredAnomalyTooltipId((prev) => (prev === exp.id ? null : prev))
                              }
                            >
                              <button
                                type="button"
                                data-testid={`anomaly-badge-${exp.id}`}
                                onClick={() => {
                                  if (openAnomalyTooltipId === exp.id) {
                                    setOpenAnomalyTooltipId(null);
                                    setHoveredAnomalyTooltipId(null);
                                  } else {
                                    setOpenAnomalyTooltipId(exp.id);
                                  }
                                }}
                                onMouseEnter={() => setHoveredAnomalyTooltipId(exp.id)}
                                aria-expanded={
                                  openAnomalyTooltipId === exp.id ||
                                  hoveredAnomalyTooltipId === exp.id
                                }
                                aria-describedby={`anomaly-tip-${exp.id}`}
                                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 min-h-[32px]"
                              >
                                <AlertTriangle
                                  className="w-3.5 h-3.5 text-amber-700 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('expensesPage.unusualAmountBadge')}</span>
                              </button>
                              {openAnomalyTooltipId === exp.id ||
                              hoveredAnomalyTooltipId === exp.id ? (
                                <div
                                  id={`anomaly-tip-${exp.id}`}
                                  role="tooltip"
                                  className="mt-1.5 w-64 max-w-full rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-ink-900 shadow-lg space-y-1.5"
                                >
                                  <div className="font-semibold text-amber-900">
                                    {t('expensesPage.unusualAmountTooltipTitle', {
                                      min: formatINR(exp.anomaly.expected_range_paise.min),
                                      max: formatINR(exp.anomaly.expected_range_paise.max)
                                    })}
                                  </div>
                                  <div className="text-ink-700">
                                    {t('expensesPage.unusualAmountBasis', {
                                      count: exp.anomaly.closed_cycles_count
                                    })}
                                  </div>
                                  {isOwnerOrAdmin ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenAnomalyTooltipId(null);
                                        setDismissTarget(exp);
                                        setDismissReason('');
                                      }}
                                      className="mt-1 inline-flex items-center justify-center rounded-md border border-amber-400 bg-surface px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 min-h-[44px] w-full"
                                    >
                                      {t('expensesPage.dismissAnomalyBtn')}
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        <div className="text-caption text-ink-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                          {exp.payer_name ? <span>Paid by: {exp.payer_name}</span> : null}
                          {!cycleId && exp.crop_name ? <span>{exp.crop_name}</span> : null}
                          {exp.applied_split_label ? (
                            <span className="text-brand-700 font-medium">
                              {t('expensesPage.appliedRuleLabel', {
                                version: exp.applied_split_rule_version ?? 1,
                                label: exp.applied_split_label
                              })}
                            </span>
                          ) : null}
                          {exp.bill_photo_url ? (
                            <button
                              type="button"
                              onClick={() => setPhotoPreviewUrl(exp.bill_photo_url)}
                              className="inline-flex items-center gap-1.5 text-brand-700 hover:underline font-medium min-h-[28px]"
                            >
                              <AuthImage
                                src={exp.bill_photo_url}
                                alt={t('expensesPage.billPhotoLabel')}
                                className="w-6 h-6 rounded object-cover border border-sand-200"
                              />
                              <span>{t('expensesPage.viewBillPhoto')}</span>
                            </button>
                          ) : failedPhoto ? (
                            <button
                              type="button"
                              disabled={retryingPhotoId === exp.id}
                              onClick={() => void handleRetryFailedPhoto(exp, failedPhoto)}
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 disabled:opacity-60"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              <span>
                                {retryingPhotoId === exp.id
                                  ? t('expensesPage.photoRetrying')
                                  : t('expensesPage.photoFailedRetry')}
                              </span>
                            </button>
                          ) : null}
                          {exp.reversal_reason ? <span>({exp.reversal_reason})</span> : null}
                          {exp.void_reason ? <span>({exp.void_reason})</span> : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <span
                          className={`text-base font-bold tabular-nums ${
                            isVoid || isReversed
                              ? 'line-through text-ink-500'
                              : exp.amount_paise < 0
                                ? 'text-red-600'
                                : 'text-ink-900'
                          }`}
                        >
                          {formatINR(exp.amount_paise)}
                        </span>

                        {!isVoid && !isSettled ? (
                          <div className="flex items-center gap-1 flex-wrap">
                            {canCurrentUserConfirmPending(exp) ? (
                              <>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                                  loading={confirmMutation.isPending}
                                  onClick={() => void handleConfirmPending(exp)}
                                >
                                  {t('expensesPage.confirmExpenseBtn')}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  leftIcon={<XCircle className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />}
                                  onClick={() => {
                                    setRejectTarget(exp);
                                    setRejectReason('');
                                  }}
                                >
                                  {t('expensesPage.rejectExpenseBtn')}
                                </Button>
                              </>
                            ) : null}
                            {canEditDraft ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={() => {
                                  setEditingExpense(exp);
                                  setEntryOpen(true);
                                }}
                              >
                                {t('expensesPage.editAction')}
                              </Button>
                            ) : null}
                            {canReversePosted ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<RotateCcw className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />}
                                onClick={() => {
                                  setReverseTarget(exp);
                                  setReverseReason('');
                                }}
                              >
                                {t('expensesPage.reverseAction')}
                              </Button>
                            ) : null}
                            {canDeleteDraft ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={
                                  <Trash2 className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
                                }
                                onClick={() => scheduleUndoVoidDraft(exp)}
                              >
                                {t('expensesPage.voidAction')}
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    </SwipeableRow>
                  );
                })}
              </div>
            </SectionCard>
          ))}
        </div>
      )}

      {/* Filters Sheet */}
      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('expensesPage.filtersTitle')}
        footer={
          <div className="flex justify-between gap-2 w-full">
            <Button
              variant="ghost"
              onClick={() => {
                setDraftFilters({});
                setAppliedFilters({});
                setFiltersOpen(false);
              }}
            >
              {t('expensesPage.clearFilters')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setAppliedFilters(draftFilters);
                setFiltersOpen(false);
              }}
            >
              {t('expensesPage.applyFilters')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label={t('expensesPage.filterCategory')}
            value={draftFilters.category_id ?? ''}
            onChange={(e) =>
              setDraftFilters((prev) => ({
                ...prev,
                category_id: e.target.value || undefined
              }))
            }
            options={[
              { value: '', label: t('expensesPage.filterAllCategories') },
              ...(categories ?? []).map((c) => ({
                value: c.category_id,
                label: pickLocalizedName(c.names, i18n.language, c.category_name)
              }))
            ]}
          />

          <Select
            label={t('expensesPage.filterPayer')}
            value={draftFilters.paid_by_user_id ?? ''}
            onChange={(e) =>
              setDraftFilters((prev) => ({
                ...prev,
                paid_by_user_id: e.target.value || undefined
              }))
            }
            options={[
              { value: '', label: t('expensesPage.filterAllPayers') },
              ...payerOptions
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DateField
              label={t('expensesPage.filterDateFrom')}
              value={draftFilters.date_from ?? ''}
              onChange={(val) =>
                setDraftFilters((prev) => ({ ...prev, date_from: val || undefined }))
              }
            />
            <DateField
              label={t('expensesPage.filterDateTo')}
              value={draftFilters.date_to ?? ''}
              onChange={(val) =>
                setDraftFilters((prev) => ({ ...prev, date_to: val || undefined }))
              }
            />
          </div>
        </div>
      </Sheet>

      <ExpenseEntrySheet
        open={entryOpen}
        onClose={() => {
          setEntryOpen(false);
          setEditingExpense(null);
        }}
        lockedCycleId={cycleId}
        lockedCycleHasPartnership={hasPartnership}
        editingExpense={editingExpense}
      />

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={t('expensesPage.voidConfirmTitle', {
          amount: voidTarget ? formatINR(voidTarget.amount_paise) : ''
        })}
        description={t('expensesPage.voidConfirmBody')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={voidMutation.isPending}
              onClick={() => void handleVoidConfirm()}
            >
              {t('expensesPage.voidAction')}
            </Button>
          </div>
        }
      >
        <div className="space-y-1.5">
          <Input
            label={t('expensesPage.voidReasonLabel')}
            placeholder={t('expensesPage.voidReasonPlaceholder')}
            value={voidReason}
            onChange={(e) => {
              setVoidReason(e.target.value);
              setVoidReasonError('');
            }}
            error={voidReasonError}
            required
          />
          <VoiceMicButton
            active={Boolean(voidTarget)}
            testId="expense-void-reason-voice-mic-btn"
            onTranscriptFinal={(transcript) => {
              const trimmed = transcript.trim();
              if (!trimmed) return;
              setVoidReason(trimmed);
              setVoidReasonError('');
            }}
          />
        </div>
      </Modal>

      {/* Bill Photo Lightbox Modal */}
      <Modal
        open={Boolean(photoPreviewUrl)}
        onClose={() => setPhotoPreviewUrl(null)}
        title={t('expensesPage.billPhotoLabel')}
        footer={
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setPhotoPreviewUrl(null)}>
              {t('common.close')}
            </Button>
          </div>
        }
      >
        {photoPreviewUrl ? (
          <AuthImage
            src={photoPreviewUrl}
            alt={t('expensesPage.billPhotoLabel')}
            className="w-full max-h-[65vh] object-contain rounded-card border border-sand-200 bg-sand-50"
          />
        ) : null}
      </Modal>

      {/* Expense Detail Modal */}
      <Modal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title={t('expensesPage.detailTitle')}
        footer={
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setDetailTarget(null)}>
              {t('common.close')}
            </Button>
          </div>
        }
      >
        {detailTarget ? (
          <div className="space-y-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-base text-ink-900">
                  {detailTarget.description ||
                    pickLocalizedName(
                      detailTarget.category_names,
                      i18n.language,
                      detailTarget.category_name ?? 'Expense'
                    )}
                </div>
                <div className="text-xs text-ink-500 mt-0.5">
                  {formatDate(detailTarget.expense_date, {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric'
                  })}{' '}
                  •{' '}
                  {pickLocalizedName(
                    detailTarget.category_names,
                    i18n.language,
                    detailTarget.category_name ?? 'Expense'
                  )}
                </div>
              </div>
              <div className="text-lg font-bold tabular-nums text-ink-900">
                {formatINR(detailTarget.amount_paise)}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-sand-200 bg-sand-50 p-3 text-xs">
              <div>
                <div className="text-ink-500">{t('expensesPage.whoPaidLabel')}</div>
                <div className="font-medium text-ink-900 mt-0.5">
                  {detailTarget.payer_name ?? '—'} ({detailTarget.paid_from})
                </div>
              </div>
              {detailTarget.bill_no ? (
                <div>
                  <div className="text-ink-500">Bill #</div>
                  <div className="font-medium text-ink-900 mt-0.5">{detailTarget.bill_no}</div>
                </div>
              ) : null}
              {detailTarget.applied_split_label ? (
                <div className="col-span-2">
                  <div className="text-ink-500">Split</div>
                  <div className="font-medium text-brand-700 mt-0.5">
                    {t('expensesPage.appliedRuleLabel', {
                      version: detailTarget.applied_split_rule_version ?? 1,
                      label: detailTarget.applied_split_label
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {detailTarget.anomaly ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <span>{t('expensesPage.unusualAmountBadge')}</span>
                </div>
                <div className="text-ink-900 font-medium">
                  {t('expensesPage.unusualAmountTooltipTitle', {
                    min: formatINR(detailTarget.anomaly.expected_range_paise.min),
                    max: formatINR(detailTarget.anomaly.expected_range_paise.max)
                  })}
                </div>
                <div className="text-ink-700">
                  {t('expensesPage.unusualAmountBasis', {
                    count: detailTarget.anomaly.closed_cycles_count
                  })}
                </div>
                {isOwnerOrAdmin ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setDismissTarget(detailTarget);
                      setDismissReason('');
                    }}
                  >
                    {t('expensesPage.dismissAnomalyBtn')}
                  </Button>
                ) : null}
              </div>
            ) : null}

            {detailTarget.bill_photo_url ? (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-ink-700">
                  {t('expensesPage.billPhotoLabel')}
                </div>
                <AuthImage
                  src={detailTarget.bill_photo_url}
                  alt={t('expensesPage.billPhotoLabel')}
                  className="w-full max-h-[50vh] object-contain rounded-card border border-sand-200 bg-sand-50"
                />
              </div>
            ) : (() => {
                const failed = findFailedPhoto(detailTarget);
                if (!failed) return null;
                return (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-amber-900">
                      {t('expensesPage.photoUploadFailedNotice')}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={retryingPhotoId === detailTarget.id}
                      onClick={() => void handleRetryFailedPhoto(detailTarget, failed)}
                    >
                      {t('expensesPage.photoFailedRetry')}
                    </Button>
                  </div>
                );
              })()}
          </div>
        ) : null}
      </Modal>

      {/* Reverse Expense Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={t('expensesPage.reverseTitle')}
        description={t('expensesPage.reverseWarning')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReverseTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={reverseMutation.isPending}
              disabled={reverseReason.trim().length < 2}
              onClick={() => void handleReverseConfirm()}
            >
              {t('expensesPage.reverseAction')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {reverseTarget ? (
            <div className="rounded-lg border border-sand-200 bg-sand-50 p-3 flex items-center justify-between text-sm">
              <span>{reverseTarget.description || reverseTarget.category_name}</span>
              <strong className="tabular-nums">{formatINR(reverseTarget.amount_paise)}</strong>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Input
              label={t('expensesPage.reverseReasonLabel')}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
            />
            <VoiceMicButton
              active={Boolean(reverseTarget)}
              testId="expense-reverse-reason-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setReverseReason(trimmed);
              }}
            />
          </div>
        </div>
      </Modal>

      {/* Reject Pending Expense Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={t('expensesPage.rejectExpenseBtn')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={rejectMutation.isPending}
              disabled={rejectReason.trim().length < 2}
              onClick={() => void handleRejectPending()}
            >
              {t('expensesPage.rejectExpenseBtn')}
            </Button>
          </div>
        }
      >
        <div className="space-y-1.5">
          <Input
            label={t('expensesPage.voidReasonLabel')}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            required
          />
          <VoiceMicButton
            active={Boolean(rejectTarget)}
            testId="expense-reject-reason-voice-mic-btn"
            onTranscriptFinal={(transcript) => {
              const trimmed = transcript.trim();
              if (!trimmed) return;
              setRejectReason(trimmed);
            }}
          />
        </div>
      </Modal>

      {/* Dismiss Expense Anomaly Modal */}
      <Modal
        open={Boolean(dismissTarget)}
        onClose={() => setDismissTarget(null)}
        title={t('expensesPage.dismissAnomalyTitle')}
        description={t('expensesPage.dismissAnomalyHint')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDismissTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={dismissAnomalyMutation.isPending}
              disabled={dismissReason.trim().length < 2}
              onClick={() => void handleDismissAnomaly()}
            >
              {t('expensesPage.dismissAnomalyBtn')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {dismissTarget?.anomaly ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs space-y-1">
              <div className="font-semibold text-amber-900">
                {dismissTarget.description || dismissTarget.category_name} —{' '}
                {formatINR(dismissTarget.amount_paise)}
              </div>
              <div className="text-ink-700">
                {t('expensesPage.unusualAmountTooltipTitle', {
                  min: formatINR(dismissTarget.anomaly.expected_range_paise.min),
                  max: formatINR(dismissTarget.anomaly.expected_range_paise.max)
                })}
              </div>
            </div>
          ) : null}
          <Input
            label={t('expensesPage.dismissAnomalyReasonLabel')}
            value={dismissReason}
            onChange={(e) => setDismissReason(e.target.value)}
            required
          />
        </div>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title={t('expensesPage.importCsvTitle')}
        description={t('expensesPage.importCsvHint')}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setCsvOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="secondary"
              loading={previewCsvMutation.isPending}
              disabled={!csvText.trim() || (!cycleId && !csvCycleId && !cycles?.[0]?.id)}
              onClick={() => void handleCsvPreview()}
            >
              {t('expensesPage.importCsvPreviewBtn')}
            </Button>
            <Button
              variant="primary"
              loading={commitCsvMutation.isPending}
              disabled={!csvPreview?.valid || (csvPreview?.valid_rows ?? 0) === 0}
              onClick={() => void handleCsvCommit()}
            >
              {t('expensesPage.importCsvCommitBtn', { count: csvPreview?.valid_rows ?? 0 })}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {!cycleId ? (
            <Select
              label={t('expensesPage.importCsvCycleLabel')}
              value={csvCycleId || cycles?.[0]?.id || ''}
              onChange={(e) => {
                setCsvCycleId(e.target.value);
                setCsvPreview(null);
              }}
              options={(cycles ?? [])
                .filter((c) => c.status !== 'settled')
                .map((c) => ({
                  value: c.id,
                  label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
                }))}
            />
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="csv-file-upload" className="block text-sm font-medium text-ink-900">
              {t('expensesPage.importCsvFileLabel')}
            </label>
            <input
              id="csv-file-upload"
              type="file"
              accept=".csv,text/csv"
              className="block w-full text-sm text-ink-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-sand-200 file:bg-sand-50 file:text-sm file:font-medium hover:file:bg-sand-100"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => {
                  setCsvText(txt);
                  setCsvPreview(null);
                });
              }}
            />
          </div>

          <Textarea
            label={t('expensesPage.importCsvPasteLabel')}
            rows={5}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvPreview(null);
            }}
          />

          {csvPreview ? (
            <div className="space-y-2.5">
              {csvPreview.valid ? (
                <div className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm font-medium text-brand-800">
                  {t('expensesPage.importCsvValidBanner', {
                    count: csvPreview.valid_rows,
                    amount: formatINR(csvPreview.total_paise)
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">
                  {csvPreview.header_errors.length > 0
                    ? csvPreview.header_errors.join('; ')
                    : t('expensesPage.importCsvErrorBanner', { count: csvPreview.error_count })}
                </div>
              )}

              {csvPreview.rows.length > 0 ? (
                <div className="max-h-56 overflow-y-auto border border-sand-200 rounded-lg divide-y divide-sand-200 text-xs">
                  {csvPreview.rows.map((r) => (
                    <div key={r.row_number} className="p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink-900">
                          #{r.row_number} • {r.raw.date || '—'} • {r.raw.category || '—'}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-medium">
                            {r.parsed ? formatINR(r.parsed.amount_paise) : r.raw.amount || '—'}
                          </span>
                          <Badge tone={r.valid ? 'success' : 'danger'}>
                            {r.valid ? 'OK' : 'Error'}
                          </Badge>
                        </div>
                      </div>
                      {r.errors.length > 0 ? (
                        <div className="text-red-600">{r.errors.join(' • ')}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
