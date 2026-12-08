import React, { useEffect, useMemo, useState } from 'react';
import {
  Bug,
  Delete,
  Droplets,
  Hammer,
  Landmark,
  Layers,
  Package,
  Sprout,
  Store,
  Tractor,
  Truck,
  Users
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  isPartnerPendingOutcome,
  useCreateExpense,
  useUpdateExpense,
  type ExpenseItem
} from '../../api/expensesAndLedger';
import {
  useCyclePartnerships,
  usePartnershipDetail,
  useSplitRuleTemplate,
  type SplitRuleTemplateItem
} from '../../api/partnerships';
import { useCycles } from '../../api/plotsAndCycles';
import { cn } from '../../lib/cn';
import { compressImageFile } from '../../lib/imageCompress';
import { uploadCompressedPhoto } from '../../api/uploads';
import { formatINR, getCurrencyPrefix, toPaise } from '../../lib/money';
import { useSeasonFilter } from '../../lib/season';
import { useAuthStore } from '../../stores/authStore';
import {
  Button,
  DateField,
  FileUpload,
  Input,
  Select,
  Sheet,
  SplitPreview,
  notify
} from '../ui';

const LAST_CATEGORY_STORAGE_KEY = 'krishios_last_expense_category_id';

const GROUP_ICONS: Record<string, React.ReactNode> = {
  seeds: <Sprout className="w-4 h-4 shrink-0" aria-hidden="true" />,
  nutrition: <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />,
  protection: <Bug className="w-4 h-4 shrink-0" aria-hidden="true" />,
  labour: <Users className="w-4 h-4 shrink-0" aria-hidden="true" />,
  machinery: <Tractor className="w-4 h-4 shrink-0" aria-hidden="true" />,
  irrigation: <Droplets className="w-4 h-4 shrink-0" aria-hidden="true" />,
  transport: <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />,
  packaging: <Package className="w-4 h-4 shrink-0" aria-hidden="true" />,
  selling: <Store className="w-4 h-4 shrink-0" aria-hidden="true" />,
  land: <Landmark className="w-4 h-4 shrink-0" aria-hidden="true" />,
  other: <Hammer className="w-4 h-4 shrink-0" aria-hidden="true" />
};

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'BACK'] as const;

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatGroupedRupeesInput(raw: string): string {
  const prefix = getCurrencyPrefix();
  if (!raw) return `${prefix} 0`;
  const [intPart, decPart] = raw.split('.');
  const cleanInt = intPart.replace(/^0+(?=\d)/, '') || '0';
  const formattedInt = new Intl.NumberFormat('en-IN').format(Number(cleanInt) || 0);
  if (decPart !== undefined) {
    return `${prefix} ${formattedInt}.${decPart.slice(0, 2)}`;
  }
  return `${prefix} ${formattedInt}`;
}

export interface ExpenseEntrySheetProps {
  open: boolean;
  onClose: () => void;
  lockedCycleId?: string;
  lockedCycleHasPartnership?: boolean;
  editingExpense?: ExpenseItem | null;
}

export function ExpenseEntrySheet({
  open,
  onClose,
  lockedCycleId,
  lockedCycleHasPartnership,
  editingExpense
}: ExpenseEntrySheetProps) {
  const { t, i18n } = useTranslation();
  const isMarathi = i18n.language === 'mr';
  const { season } = useSeasonFilter();
  const currentUser = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);

  const { data: categories } = useSplitRuleTemplate();
  const { data: cycles } = useCycles(season);

  const [cycleId, setCycleId] = useState(lockedCycleId ?? '');
  const [categoryId, setCategoryId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paidByUserId, setPaidByUserId] = useState('');
  const [paidFrom, setPaidFrom] = useState<'cash' | 'bank' | 'upi' | 'credit'>('cash');
  const [expenseDate, setExpenseDate] = useState(todayYmd);
  const [description, setDescription] = useState('');
  const [billPhotoUrl, setBillPhotoUrl] = useState('');
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [clientUuid, setClientUuid] = useState(makeUuid);

  const selectedCycle = useMemo(
    () => cycles?.find((c) => c.id === cycleId) ?? null,
    [cycles, cycleId]
  );

  const hasPartnership = Boolean(
    lockedCycleId ? lockedCycleHasPartnership : selectedCycle?.has_partnership
  );

  const { data: cyclePartners } = useCyclePartnerships(
    cycleId || undefined,
    open && hasPartnership
  );
  const activePartner = useMemo(
    () => cyclePartners?.find((p) => p.status !== 'closed') ?? null,
    [cyclePartners]
  );
  const { data: partnerDetail } = usePartnershipDetail(activePartner?.id);

  const createExpense = useCreateExpense();
  const updateExpense = useUpdateExpense();

  const ownerId = typeof farm?.owner_user_id === 'string' ? farm.owner_user_id : '';
  const farmerUserId = ownerId || currentUser?.id || '';

  useEffect(() => {
    if (!open) return;

    if (editingExpense) {
      setCycleId(editingExpense.cycle_id);
      setCategoryId(editingExpense.category_id);
      const rs = (editingExpense.amount_paise / 100).toFixed(2).replace(/\.00$/, '');
      setAmountText(rs);
      setPaidByUserId(editingExpense.paid_by_user_id);
      setPaidFrom(editingExpense.paid_from);
      setExpenseDate(editingExpense.expense_date.slice(0, 10));
      setDescription(editingExpense.description);
      setBillPhotoUrl(editingExpense.bill_photo_url);
      return;
    }

    const defaultCycleId = lockedCycleId || cycles?.[0]?.id || '';
    setCycleId(defaultCycleId);

    const savedCatId =
      typeof window !== 'undefined' ? window.localStorage.getItem(LAST_CATEGORY_STORAGE_KEY) : null;
    const validSaved = categories?.some((c) => c.category_id === savedCatId);
    setCategoryId(
      validSaved && savedCatId ? savedCatId : (categories?.[0]?.category_id ?? '')
    );

    setAmountText('');
    setPaidByUserId(
      currentUser?.role === 'partner' && hasPartnership ? currentUser.id : farmerUserId
    );
    setPaidFrom('cash');
    setExpenseDate(todayYmd());
    setDescription('');
    setBillPhotoUrl('');
    setClientUuid(makeUuid());
  }, [
    open,
    editingExpense,
    lockedCycleId,
    cycles,
    categories,
    farmerUserId,
    currentUser?.id,
    currentUser?.role,
    hasPartnership
  ]);

  // If cycle switches to solo (non-partnered), ensure payer defaults back to farmer
  useEffect(() => {
    if (!hasPartnership && farmerUserId) {
      setPaidByUserId(farmerUserId);
    }
  }, [hasPartnership, farmerUserId]);

  const groupedCategories = useMemo(() => {
    const groups = new Map<string, SplitRuleTemplateItem[]>();
    for (const cat of categories ?? []) {
      const bucket = groups.get(cat.group) ?? [];
      bucket.push(cat);
      groups.set(cat.group, bucket);
    }
    return Array.from(groups.entries());
  }, [categories]);

  const amountPaise = toPaise(amountText);

  const activeRuleForCategory = useMemo(() => {
    const cat = categories?.find((c) => c.category_id === categoryId);
    if (!hasPartnership || !activePartner || !partnerDetail) {
      return {
        farmer_pct: cat?.farmer_pct ?? 50,
        partner_pct: cat?.partner_pct ?? 50
      };
    }
    const matchingRule = partnerDetail.rules.find((r) => r.category_id === categoryId);
    if (matchingRule) {
      return {
        farmer_pct: matchingRule.farmer_pct,
        partner_pct: matchingRule.partner_pct
      };
    }
    return {
      farmer_pct: cat?.farmer_pct ?? 50,
      partner_pct: cat?.partner_pct ?? 50
    };
  }, [categories, categoryId, hasPartnership, activePartner, partnerDetail]);

  const handleKeypadPress = (key: (typeof KEYPAD_KEYS)[number]) => {
    if (key === 'BACK') {
      setAmountText((prev) => prev.slice(0, -1));
      return;
    }
    if (key === '.') {
      setAmountText((prev) => (prev.includes('.') ? prev : `${prev || '0'}.`));
      return;
    }
    setAmountText((prev) => {
      if (prev.includes('.')) {
        const [, dec] = prev.split('.');
        if ((dec ?? '').length >= 2) return prev;
      }
      if (prev === '0') return key;
      return `${prev}${key}`;
    });
  };

  const handlePhotoSelect = async (file: File | null) => {
    if (!file) {
      setBillPhotoUrl('');
      return;
    }
    setCompressingPhoto(true);
    try {
      const compressed = await compressImageFile(file);
      const uploadedUrl = await uploadCompressedPhoto(compressed, 'bill');
      setBillPhotoUrl(uploadedUrl);
    } catch {
      notify.error('Could not process image');
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSelectCategory = (nextCatId: string) => {
    setCategoryId(nextCatId);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_CATEGORY_STORAGE_KEY, nextCatId);
    }
  };

  const saveEntry = async (keepOpenForAnother: boolean) => {
    if (!cycleId || !categoryId || amountPaise <= 0) {
      notify.error(t('expensesPage.amountLabel'));
      return;
    }

    const effectivePayer = hasPartnership ? paidByUserId || farmerUserId : farmerUserId;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_CATEGORY_STORAGE_KEY, categoryId);
    }

    try {
      if (editingExpense) {
        const res = await updateExpense.mutateAsync({
          id: editingExpense.id,
          patch: {
            category_id: categoryId,
            amount_paise: amountPaise,
            paid_by_user_id: effectivePayer,
            paid_from: paidFrom,
            expense_date: expenseDate,
            description: description.trim(),
            bill_photo_url: billPhotoUrl
          }
        });
        notify.success(
          isPartnerPendingOutcome(res)
            ? t('requests.submittedForApproval')
            : t('expensesPage.updatedMsg')
        );
        onClose();
        return;
      }

      const res = await createExpense.mutateAsync({
        client_uuid: clientUuid,
        cycle_id: cycleId,
        plot_id: selectedCycle?.plot_id ?? null,
        category_id: categoryId,
        description: description.trim(),
        amount_paise: amountPaise,
        paid_by_user_id: effectivePayer,
        paid_from: paidFrom,
        bill_photo_url: billPhotoUrl,
        expense_date: expenseDate
      });

      notify.success(
        isPartnerPendingOutcome(res)
          ? t('requests.submittedForApproval')
          : t('expensesPage.savedMsg')
      );
      if (keepOpenForAnother) {
        setAmountText('');
        setDescription('');
        setBillPhotoUrl('');
        setClientUuid(makeUuid());
      } else {
        onClose();
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const partnerSharePaise = Math.floor((amountPaise * activeRuleForCategory.partner_pct) / 100);
  const farmerSharePaise = amountPaise - partnerSharePaise;
  const partnerPaid = Boolean(activePartner && paidByUserId === activePartner.partner_user_id);

  const isSaving = createExpense.isPending || updateExpense.isPending;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editingExpense ? t('expensesPage.editExpense') : t('expensesPage.addExpense')}
      className="max-w-2xl"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {!editingExpense ? (
            <Button
              variant="secondary"
              disabled={amountPaise <= 0 || !cycleId || !categoryId || compressingPhoto}
              loading={isSaving}
              onClick={() => void saveEntry(true)}
            >
              {t('expensesPage.saveAndAdd')}
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={amountPaise <= 0 || !cycleId || !categoryId || compressingPhoto}
            loading={isSaving}
            onClick={() => void saveEntry(false)}
          >
            {t('expensesPage.saveExpense')}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {!lockedCycleId ? (
          <Select
            label={t('expensesPage.filterCycle')}
            value={cycleId}
            disabled={Boolean(editingExpense)}
            onChange={(e) => setCycleId(e.target.value)}
            options={(cycles ?? [])
              .filter((c) => c.status !== 'settled')
              .map((c) => ({
                value: c.id,
                label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
              }))}
          />
        ) : null}

        {/* Large Field-Friendly Amount Display + Keypad */}
        <div className="rounded-card border border-sand-200 bg-sand-50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <label htmlFor="expense-amount-input" className="text-sm font-medium text-ink-700">
              {t('expensesPage.amountLabel')}
            </label>
            <span className="text-display-md font-bold text-brand-800 tabular-nums">
              {formatGroupedRupeesInput(amountText)}
            </span>
          </div>

          <Input
            id="expense-amount-input"
            inputMode="decimal"
            prefix="Rs"
            placeholder="0"
            value={amountText}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/[^0-9.]/g, '');
              setAmountText(cleaned);
            }}
            className="text-right text-lg font-bold tabular-nums"
          />

          <div className="grid grid-cols-3 gap-2">
            {KEYPAD_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handleKeypadPress(key)}
                className="min-h-[48px] rounded-lg border border-sand-200 bg-surface hover:bg-sand-100 active:bg-brand-50 text-lg font-semibold text-ink-900 tabular-nums flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                {key === 'BACK' ? <Delete className="w-5 h-5" aria-hidden="true" /> : key}
              </button>
            ))}
          </div>
        </div>

        {/* Grouped Category Chip Grid */}
        <div className="space-y-3">
          <div className="text-sm font-medium text-ink-900">{t('expensesPage.categoryLabel')}</div>
          <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
            {groupedCategories.map(([group, items]) => (
              <div key={group} className="space-y-1.5">
                <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
                  {t(`expensesPage.groups.${group}`)}
                </div>
                <div className="flex flex-wrap gap-2">
                  {items.map((cat) => {
                    const selected = cat.category_id === categoryId;
                    const label = isMarathi && cat.local_name ? cat.local_name : cat.category_name;
                    return (
                      <button
                        key={cat.category_id}
                        type="button"
                        onClick={() => handleSelectCategory(cat.category_id)}
                        className={cn(
                          'min-h-[44px] px-3 py-1.5 rounded-chip border text-sm font-medium inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                          selected
                            ? 'bg-brand-700 text-surface border-brand-700'
                            : 'bg-surface text-ink-900 border-sand-200 hover:bg-sand-100'
                        )}
                      >
                        {GROUP_ICONS[cat.group] ?? GROUP_ICONS.other}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Partner-only controls: completely omitted when has_partnership === false */}
        {hasPartnership && activePartner ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-ink-900">
                {t('expensesPage.whoPaidLabel')}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaidByUserId(farmerUserId)}
                  className={cn(
                    'min-h-[52px] rounded-card border px-4 py-2.5 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                    !partnerPaid
                      ? 'bg-brand-700 text-surface border-brand-700'
                      : 'bg-surface text-ink-900 border-sand-200 hover:bg-sand-50'
                  )}
                >
                  {t('expensesPage.farmerOption')}
                </button>
                <button
                  type="button"
                  onClick={() => setPaidByUserId(activePartner.partner_user_id)}
                  className={cn(
                    'min-h-[52px] rounded-card border px-4 py-2.5 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                    partnerPaid
                      ? 'bg-brand-700 text-surface border-brand-700'
                      : 'bg-surface text-ink-900 border-sand-200 hover:bg-sand-50'
                  )}
                >
                  {activePartner.partner_name}
                </button>
              </div>
            </div>

            {amountPaise > 0 ? (
              <div className="space-y-1.5">
                <SplitPreview
                  amountPaise={amountPaise}
                  farmerPct={activeRuleForCategory.farmer_pct}
                  partnerPct={activeRuleForCategory.partner_pct}
                  farmerLabel={t('expensesPage.farmerOption')}
                  partnerLabel={activePartner.partner_name}
                />
                <p className="text-caption font-medium text-ink-700">
                  {t('expensesPage.splitSummaryLine', {
                    partnerAmount: formatINR(partnerSharePaise),
                    farmerAmount: formatINR(farmerSharePaise)
                  })}
                </p>
                {!partnerPaid && partnerSharePaise > 0 ? (
                  <p className="text-caption font-semibold text-amber-600">
                    {t('expensesPage.partnerOwesDelta', {
                      amount: formatINR(partnerSharePaise)
                    })}
                  </p>
                ) : partnerPaid && farmerSharePaise > 0 ? (
                  <p className="text-caption font-semibold text-brand-700">
                    {t('expensesPage.farmerOwesDelta', {
                      amount: formatINR(farmerSharePaise)
                    })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <DateField
            label={t('expensesPage.dateLabel')}
            value={expenseDate}
            onChange={setExpenseDate}
          />
          <Select
            label={t('expensesPage.paidFromLabel')}
            value={paidFrom}
            onChange={(e) =>
              setPaidFrom(e.target.value as 'cash' | 'bank' | 'upi' | 'credit')
            }
            options={[
              { value: 'cash', label: 'Cash' },
              { value: 'upi', label: 'UPI' },
              { value: 'bank', label: 'Bank' },
              { value: 'credit', label: 'Credit' }
            ]}
          />
        </div>

        <Input
          label={t('expensesPage.descriptionLabel')}
          placeholder={t('expensesPage.descriptionPlaceholder')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <FileUpload
          label={t('expensesPage.billPhotoLabel')}
          hint={compressingPhoto ? t('expensesPage.billPhotoCompressing') : undefined}
          previewUrl={billPhotoUrl || null}
          onFileSelect={(file) => void handlePhotoSelect(file)}
          onClear={() => setBillPhotoUrl('')}
        />
      </div>
    </Sheet>
  );
}
