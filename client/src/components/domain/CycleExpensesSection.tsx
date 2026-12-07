import React, { useMemo, useState } from 'react';
import { Edit3, Filter, Plus, ReceiptIndianRupee, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useExpenses,
  useVoidExpense,
  type ExpenseFilterParams,
  type ExpenseItem
} from '../../api/expensesAndLedger';
import { useSplitRuleTemplate } from '../../api/partnerships';
import { useCapability } from '../../hooks/useCapability';
import { formatINR } from '../../lib/money';
import {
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
  notify
} from '../ui';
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
  const isMarathi = i18n.language === 'mr';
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
  const voidMutation = useVoidExpense();

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, { dateKey: string; items: ExpenseItem[]; totalPaise: number }>();
    for (const item of expenses ?? []) {
      const dateKey = item.expense_date.slice(0, 10);
      const bucket = groups.get(dateKey) ?? { dateKey, items: [], totalPaise: 0 };
      bucket.items.push(item);
      if (item.status !== 'void') {
        bucket.totalPaise += item.amount_paise;
      }
      groups.set(dateKey, bucket);
    }
    return Array.from(groups.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [expenses]);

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
        ) : null}
      </div>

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
              title={new Date(`${group.dateKey}T00:00:00Z`).toLocaleDateString('en-IN', {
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
                  const catLabel =
                    isMarathi && exp.category_local_name
                      ? exp.category_local_name
                      : (exp.category_name ?? 'Expense');

                  return (
                    <div
                      key={exp.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-semibold ${
                              isVoid ? 'line-through text-ink-500' : 'text-ink-900'
                            }`}
                          >
                            {exp.description || catLabel}
                          </span>
                          <Badge tone="neutral">{catLabel}</Badge>
                          {isVoid ? (
                            <Badge tone="danger">{t('expensesPage.voidBadge')}</Badge>
                          ) : null}
                        </div>
                        <div className="text-caption text-ink-500 flex flex-wrap gap-x-3">
                          {exp.payer_name ? <span>Paid by: {exp.payer_name}</span> : null}
                          {!cycleId && exp.crop_name ? <span>{exp.crop_name}</span> : null}
                          {exp.void_reason ? <span>({exp.void_reason})</span> : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <span
                          className={`text-base font-bold tabular-nums ${
                            isVoid ? 'line-through text-ink-500' : 'text-ink-900'
                          }`}
                        >
                          {formatINR(exp.amount_paise)}
                        </span>

                        {!isVoid && !isSettled ? (
                          <div className="flex items-center gap-1">
                            {canWrite ? (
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
                            {canVoid ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={
                                  <Trash2 className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
                                }
                                onClick={() => {
                                  setVoidTarget(exp);
                                  setVoidReason('');
                                  setVoidReasonError('');
                                }}
                              >
                                {t('expensesPage.voidAction')}
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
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
                label: isMarathi && c.local_name ? c.local_name : c.category_name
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
      </Modal>
    </div>
  );
}
