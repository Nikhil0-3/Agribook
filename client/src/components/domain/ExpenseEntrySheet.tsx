import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
import { pickLocalizedName } from '../../lib/localizedNames';
import {
  checkExpenseDuplicate,
  isPartnerPendingOutcome,
  useCreateExpense,
  useCreateSharedAreaExpenses,
  usePreviewAreaSplit,
  useUpdateExpense,
  type AreaSplitPreviewResult,
  type DuplicateExpenseCheckResult,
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
import { parseSpokenExpenseTranscript } from '../../lib/voiceParser';
import {
  enqueueQueuedPhoto,
  extractQueuedPhotoId,
  PhotoQueueLimitError,
  removeQueuedPhoto,
  toQueuedPhotoUri
} from '../../lib/offlineOutbox';
import { uploadCompressedPhotoBlob } from '../../api/uploads';
import { useOfflineStore } from '../../stores/offlineStore';
import { formatINR, getCurrencyPrefix, toPaise } from '../../lib/money';
import { recordEntryTiming } from '../../lib/researchMetrics';
import { useSeasonFilter } from '../../lib/season';
import { useAuthStore } from '../../stores/authStore';
import { PhotoErrorBoundary } from '../common/PhotoErrorBoundary';
import {
  Button,
  Checkbox,
  DateField,
  FileUpload,
  Input,
  Select,
  Sheet,
  SplitPreview,
  VoiceMicButton,
  notify
} from '../ui';

const LAST_CATEGORY_STORAGE_KEY = 'krishios_last_expense_category_id';
const CATEGORY_USAGE_STORAGE_KEY = 'agribook_category_usage_v1';

function readCategoryUsageCounts(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CATEGORY_USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function recordCategoryUsage(catId: string): Record<string, number> {
  const counts = readCategoryUsageCounts();
  const next = { ...counts, [catId]: (counts[catId] ?? 0) + 1 };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CATEGORY_USAGE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota
    }
  }
  return next;
}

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

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'BACK'] as const;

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
  const [billPhotoKey, setBillPhotoKey] = useState('');
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [pendingRetryPhotoId, setPendingRetryPhotoId] = useState('');
  const [photoUploadError, setPhotoUploadError] = useState('');
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  useEffect(() => {
    return () => {
      if (localPreviewUrl && localPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);
  const [categoryUsage, setCategoryUsage] = useState<Record<string, number>>(() =>
    readCategoryUsageCounts()
  );
  const [clientUuid, setClientUuid] = useState(makeUuid);
  const openStartedAtRef = useRef<number>(Date.now());
  const [sharedAreaMode, setSharedAreaMode] = useState(false);
  const [selectedAreaCycleIds, setSelectedAreaCycleIds] = useState<string[]>([]);
  const [areaPreview, setAreaPreview] = useState<AreaSplitPreviewResult | null>(null);
  const [duplicateCheck, setDuplicateCheck] = useState<DuplicateExpenseCheckResult | null>(null);
  const userEditedAmountRef = useRef(false);
  const userEditedCategoryRef = useRef(false);
  const userEditedNoteRef = useRef(false);

  const selectedCycle = useMemo(
    () => cycles?.find((c) => c.id === cycleId) ?? null,
    [cycles, cycleId]
  );

  const nonSettledCycles = useMemo(
    () => (cycles ?? []).filter((c) => c.status !== 'settled'),
    [cycles]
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
  const { mutateAsync: runAreaSplitPreview, isPending: isAreaPreviewPending } = usePreviewAreaSplit();
  const createSharedArea = useCreateSharedAreaExpenses();

  const ownerId = typeof farm?.owner_user_id === 'string' ? farm.owner_user_id : '';
  const farmerUserId = ownerId || currentUser?.id || '';
  const firstCycleId = nonSettledCycles[0]?.id ?? cycles?.[0]?.id ?? '';
  const firstCategoryId = categories?.[0]?.category_id ?? '';
  const editingExpenseId = editingExpense?.id ?? '';

  useEffect(() => {
    if (!open) return;
    openStartedAtRef.current = Date.now();
    userEditedAmountRef.current = false;
    userEditedCategoryRef.current = false;
    userEditedNoteRef.current = false;

    if (editingExpense) {
      setSharedAreaMode(false);
      setSelectedAreaCycleIds([]);
      setAreaPreview(null);
      setDuplicateCheck(null);
      setCycleId(editingExpense.cycle_id);
      setCategoryId(editingExpense.category_id);
      const rs = String(Math.round(editingExpense.amount_paise / 100));
      setAmountText(rs);
      setPaidByUserId(editingExpense.paid_by_user_id);
      setPaidFrom(editingExpense.paid_from);
      setExpenseDate(editingExpense.expense_date.slice(0, 10));
      setDescription(editingExpense.description);
      setBillPhotoUrl(editingExpense.bill_photo_url);
      setBillPhotoKey(editingExpense.bill_photo_key ?? '');
      setLocalPreviewUrl('');
      setPendingRetryPhotoId('');
      setPhotoUploadError('');
      return;
    }

    const defaultCycleId = lockedCycleId || firstCycleId;
    setSharedAreaMode(false);
    setSelectedAreaCycleIds([]);
    setAreaPreview(null);
    setDuplicateCheck(null);
    setCycleId(defaultCycleId);

    const savedCatId =
      typeof window !== 'undefined' ? window.localStorage.getItem(LAST_CATEGORY_STORAGE_KEY) : null;
    const validSaved = categories?.some((c) => c.category_id === savedCatId);
    setCategoryId(validSaved && savedCatId ? savedCatId : firstCategoryId);

    setAmountText('');
    setPaidByUserId(
      currentUser?.role === 'partner' && hasPartnership ? currentUser.id : farmerUserId
    );
    setPaidFrom('cash');
    setExpenseDate(todayYmd());
    setDescription('');
    setBillPhotoUrl('');
    setBillPhotoKey('');
    setLocalPreviewUrl('');
    setPendingRetryPhotoId('');
    setPhotoUploadError('');
    setClientUuid(makeUuid());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingExpenseId, lockedCycleId]);

  // If cycle switches to solo (non-partnered), ensure payer defaults back to farmer
  useEffect(() => {
    if (!hasPartnership && farmerUserId) {
      setPaidByUserId(farmerUserId);
    }
  }, [hasPartnership, farmerUserId]);

  const frequentCategories = useMemo(() => {
    if (!categories || categories.length === 0) return [];
    const sorted = [...categories].sort((a, b) => {
      const diff = (categoryUsage[b.category_id] ?? 0) - (categoryUsage[a.category_id] ?? 0);
      if (diff !== 0) return diff;
      return 0;
    });
    return sorted.slice(0, 3);
  }, [categories, categoryUsage]);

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

  useEffect(() => {
    if (!open || editingExpense || sharedAreaMode || !cycleId || !categoryId || amountPaise <= 0 || !expenseDate) {
      setDuplicateCheck(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkExpenseDuplicate({
        cycle_id: cycleId,
        category_id: categoryId,
        amount_paise: amountPaise,
        expense_date: expenseDate,
        description: description.trim()
      })
        .then((res) => {
          if (!cancelled) {
            setDuplicateCheck(res.duplicate ? res : null);
          }
        })
        .catch(() => {
          if (!cancelled) setDuplicateCheck(null);
        });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, editingExpense, sharedAreaMode, cycleId, categoryId, amountPaise, expenseDate, description]);

  useEffect(() => {
    if (!open || !sharedAreaMode || amountPaise <= 0 || selectedAreaCycleIds.length < 2) {
      setAreaPreview(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void runAreaSplitPreview({
        amount_paise: amountPaise,
        cycle_ids: selectedAreaCycleIds
      })
        .then((res) => {
          if (!cancelled) setAreaPreview(res);
        })
        .catch(() => {
          if (!cancelled) setAreaPreview(null);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, sharedAreaMode, amountPaise, selectedAreaCycleIds, runAreaSplitPreview]);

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
    userEditedAmountRef.current = true;
    if (key === 'BACK') {
      setAmountText((prev) => prev.slice(0, -1));
      return;
    }
    setAmountText((prev) => {
      if (key === '00') {
        if (!prev || prev === '0') return '0';
        return `${prev}00`.slice(0, 9);
      }
      if (prev === '0') return key;
      return `${prev}${key}`.slice(0, 9);
    });
  };

  const handlePhotoSelect = async (file: File | null) => {
    const previousQueueId = pendingRetryPhotoId || extractQueuedPhotoId(billPhotoUrl) || '';
    if (!file) {
      if (previousQueueId) void removeQueuedPhoto(previousQueueId);
      setLocalPreviewUrl('');
      setBillPhotoUrl('');
      setBillPhotoKey('');
      setPendingRetryPhotoId('');
      setPhotoUploadError('');
      return;
    }

    setCompressingPhoto(true);
    setPhotoUploadError('');
    try {
      const compressedBlob = await compressImageFile(file);
      const previewObjectUrl = URL.createObjectURL(compressedBlob);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        try {
          if (previousQueueId) await removeQueuedPhoto(previousQueueId);
          const queued = await enqueueQueuedPhoto(compressedBlob);
          setLocalPreviewUrl(previewObjectUrl);
          setBillPhotoUrl(toQueuedPhotoUri(queued.id));
          setBillPhotoKey('');
          setPendingRetryPhotoId('');
        } catch (queueErr) {
          URL.revokeObjectURL(previewObjectUrl);
          const msg =
            queueErr instanceof PhotoQueueLimitError
              ? t('expensesPage.photoQueueFullError')
              : t('expensesPage.photoTooLargeToProcess');
          setPhotoUploadError(msg);
          notify.error(msg);
        }
        return;
      }

      try {
        const uploaded = await uploadCompressedPhotoBlob(compressedBlob, 'bill', {
          requireOnline: true
        });
        if (previousQueueId) void removeQueuedPhoto(previousQueueId);
        setLocalPreviewUrl(previewObjectUrl);
        setBillPhotoUrl(uploaded.url);
        setBillPhotoKey(uploaded.key);
        setPendingRetryPhotoId('');
      } catch (uploadErr) {
        try {
          if (previousQueueId) await removeQueuedPhoto(previousQueueId);
          const queued = await enqueueQueuedPhoto(compressedBlob);
          const errMsg = uploadErr instanceof Error ? uploadErr.message : 'Photo upload failed';
          setLocalPreviewUrl(previewObjectUrl);
          setBillPhotoUrl('');
          setBillPhotoKey('');
          setPendingRetryPhotoId(queued.id);
          setPhotoUploadError(errMsg);
          notify.error(t('expensesPage.photoUploadFailedNotice'));
        } catch (queueErr) {
          URL.revokeObjectURL(previewObjectUrl);
          const msg =
            queueErr instanceof PhotoQueueLimitError
              ? t('expensesPage.photoQueueFullError')
              : t('expensesPage.photoTooLargeToProcess');
          setPhotoUploadError(msg);
          notify.error(msg);
        }
      }
    } catch {
      const msg = t('expensesPage.photoTooLargeToProcess');
      setPhotoUploadError(msg);
      notify.error(msg);
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSelectCategory = (nextCatId: string) => {
    userEditedCategoryRef.current = true;
    setCategoryId(nextCatId);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_CATEGORY_STORAGE_KEY, nextCatId);
    }
  };

  const handleVoiceExpenseTranscript = (transcript: string) => {
    const trimmed = transcript.trim();
    if (!trimmed) return;
    const candidates = (categories ?? []).map((cat) => ({
      id: cat.category_id,
      name: cat.category_name,
      names: cat.names ?? null,
      group: cat.group
    }));
    const parsed = parseSpokenExpenseTranscript(trimmed, candidates, i18n.language);

    if (parsed.amountRupees !== null && (!amountText.trim() || !userEditedAmountRef.current)) {
      setAmountText(String(parsed.amountRupees));
    }
    if (parsed.categoryId && (!categoryId || !userEditedCategoryRef.current)) {
      setCategoryId(parsed.categoryId);
    }
    if (parsed.note && (!description.trim() || !userEditedNoteRef.current)) {
      setDescription(parsed.note);
    }
  };

  const saveEntry = async (keepOpenForAnother: boolean) => {
    if (sharedAreaMode) {
      if (selectedAreaCycleIds.length < 2 || !categoryId || amountPaise <= 0) {
        notify.error(t('expensesPage.amountLabel'));
        return;
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LAST_CATEGORY_STORAGE_KEY, categoryId);
      }
      try {
        const res = await createSharedArea.mutateAsync({
          client_uuid: clientUuid,
          cycle_ids: selectedAreaCycleIds,
          category_id: categoryId,
          amount_paise: amountPaise,
          expense_date: expenseDate,
          paid_by_user_id: farmerUserId || undefined,
          paid_from: paidFrom,
          description: description.trim()
        });
        notify.success(t('expensesPage.sharedAreaSaved', { count: res.expenses.length }));
        if (keepOpenForAnother) {
          setAmountText('');
          setDescription('');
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
      return;
    }

    if (!cycleId || !categoryId || amountPaise <= 0) {
      notify.error(t('expensesPage.amountLabel'));
      return;
    }

    const effectivePayer = hasPartnership ? paidByUserId || farmerUserId : farmerUserId;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_CATEGORY_STORAGE_KEY, categoryId);
      setCategoryUsage(recordCategoryUsage(categoryId));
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
            bill_photo_url: pendingRetryPhotoId ? '' : billPhotoUrl,
            bill_photo_key: pendingRetryPhotoId ? '' : billPhotoKey,
            expected_updated_at: editingExpense.updated_at
          }
        });
        if (pendingRetryPhotoId) {
          useOfflineStore.getState().setFailedPhotoUpload({
            expenseId: editingExpense.id,
            clientUuid: editingExpense.client_uuid ?? undefined,
            cycleId: editingExpense.cycle_id,
            photoQueueId: pendingRetryPhotoId,
            error: photoUploadError || 'Photo upload failed',
            failedAt: new Date().toISOString()
          });
        }
        notify.success(
          isPartnerPendingOutcome(res)
            ? t('requests.submittedForApproval')
            : t('expensesPage.updatedMsg')
        );
        onClose();
        return;
      }

      const preSaveDup = await checkExpenseDuplicate({
        cycle_id: cycleId,
        category_id: categoryId,
        amount_paise: amountPaise,
        expense_date: expenseDate,
        description: description.trim()
      }).catch(() => null);
      if (preSaveDup?.duplicate) {
        setDuplicateCheck(preSaveDup);
        notify.warning(t('expensesPage.duplicateWarningTitle'));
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
        bill_photo_url: pendingRetryPhotoId ? '' : billPhotoUrl,
        bill_photo_key: pendingRetryPhotoId ? '' : billPhotoKey,
        expense_date: expenseDate
      });

      if (res && typeof res === 'object' && 'duplicate_warning' in res) {
        const warnObj = (res as { duplicate_warning?: { message?: string } }).duplicate_warning;
        if (warnObj?.message) {
          notify.warning(warnObj.message);
        }
      }

      if (pendingRetryPhotoId && !isPartnerPendingOutcome(res) && res.id) {
        useOfflineStore.getState().setFailedPhotoUpload({
          expenseId: res.id,
          clientUuid: res.client_uuid ?? clientUuid,
          cycleId,
          photoQueueId: pendingRetryPhotoId,
          error: photoUploadError || 'Photo upload failed',
          failedAt: new Date().toISOString()
        });
      }

      if (isPartnerPendingOutcome(res)) {
        notify.success(t('requests.submittedForApproval'));
      } else if (res.status === 'pending') {
        notify.info(t('expensesPage.pendingApprovalSavedMsg'));
      } else {
        notify.success(t('expensesPage.savedMsg'));
      }
      recordEntryTiming({
        operation: 'expense',
        startedAtMs: openStartedAtRef.current,
        offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
        language: i18n.language
      });
      if (keepOpenForAnother) {
        openStartedAtRef.current = Date.now();
        setAmountText('');
        setDescription('');
        setBillPhotoUrl('');
        setBillPhotoKey('');
        setLocalPreviewUrl('');
        setPendingRetryPhotoId('');
        setPhotoUploadError('');
        setClientUuid(makeUuid());
        setDuplicateCheck(null);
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

  const isSaving = createExpense.isPending || updateExpense.isPending || createSharedArea.isPending;
  const canSave = sharedAreaMode
    ? amountPaise > 0 && selectedAreaCycleIds.length >= 2 && Boolean(categoryId) && !compressingPhoto
    : amountPaise > 0 && Boolean(cycleId) && Boolean(categoryId) && !compressingPhoto;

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
              disabled={!canSave}
              loading={isSaving}
              onClick={() => void saveEntry(true)}
            >
              {t('expensesPage.saveAndAdd')}
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={!canSave}
            loading={isSaving}
            onClick={() => void saveEntry(false)}
          >
            {t('expensesPage.saveExpense')}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <VoiceMicButton
          variant="primary"
          active={open}
          hint={t('voice.speakHintExpense')}
          testId="expense-voice-speak-btn"
          onTranscriptFinal={handleVoiceExpenseTranscript}
        />

        {!lockedCycleId && !editingExpense && nonSettledCycles.length >= 2 ? (
          <div className="rounded-card border border-sand-200 bg-sand-50 p-3 space-y-2.5">
            <Checkbox
              checked={sharedAreaMode}
              onChange={(checked) => {
                setSharedAreaMode(checked);
                if (checked && selectedAreaCycleIds.length === 0) {
                  setSelectedAreaCycleIds(nonSettledCycles.slice(0, 2).map((c) => c.id));
                }
              }}
              label={t('expensesPage.sharedAreaMode')}
            />
            {sharedAreaMode ? (
              <div className="space-y-2 pt-1">
                <div className="text-caption font-medium text-ink-700">
                  {t('expensesPage.sharedAreaSelectCycles')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {nonSettledCycles.map((c) => {
                    const checked = selectedAreaCycleIds.includes(c.id);
                    return (
                      <Checkbox
                        key={c.id}
                        checked={checked}
                        onChange={(next) => {
                          setSelectedAreaCycleIds((prev) =>
                            next ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                          );
                        }}
                        label={`${c.plot_name || c.crop_name} (${c.area} ${c.plot_area_unit || 'acre'})`}
                      />
                    );
                  })}
                </div>
                {areaPreview ? (
                  <div className="rounded-lg border border-brand-200 bg-brand-50/70 p-3 space-y-1.5">
                    <div className="text-caption font-semibold text-brand-800">
                      {t('expensesPage.sharedAreaPreviewTitle')}
                    </div>
                    <div className="divide-y divide-brand-100">
                      {areaPreview.shares.map((s) => (
                        <div
                          key={s.cycle_id ?? s.plot_name}
                          className="py-1.5 flex items-center justify-between gap-2 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-ink-900 truncate">
                              {s.plot_name || s.crop_name}
                            </div>
                            <div className="text-caption text-ink-500">
                              {t('expensesPage.sharedAreaAcres', {
                                acres: s.normalized_acres.toFixed(2),
                                pct: s.share_pct.toFixed(1)
                              })}
                            </div>
                          </div>
                          <span className="font-bold tabular-nums text-brand-800">
                            {formatINR(s.amount_paise)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : isAreaPreviewPending ? (
                  <div className="h-14 animate-pulse rounded-lg bg-sand-100" />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {!lockedCycleId && !sharedAreaMode ? (
          <Select
            label={t('expensesPage.filterCycle')}
            value={cycleId}
            disabled={Boolean(editingExpense)}
            onChange={(e) => setCycleId(e.target.value)}
            options={nonSettledCycles.map((c) => ({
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
            inputMode="numeric"
            prefix={getCurrencyPrefix()}
            placeholder="0"
            value={amountText}
            onChange={(e) => {
              userEditedAmountRef.current = true;
              const cleaned = e.target.value.replace(/[^0-9]/g, '').slice(0, 9);
              setAmountText(cleaned);
            }}
            className="text-right text-lg font-bold tabular-nums"
          />

          <div className="grid grid-cols-3 gap-2">
            {KEYPAD_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                aria-label={key === 'BACK' ? t('auth.backspace') : undefined}
                onClick={() => handleKeypadPress(key)}
                className="min-h-[54px] rounded-lg border border-sand-200 bg-surface hover:bg-sand-100 active:bg-brand-50 text-xl font-semibold text-ink-900 tabular-nums flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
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
            {frequentCategories.length > 0 ? (
              <div className="space-y-1.5 pb-1 border-b border-sand-200">
                <div className="text-caption font-semibold uppercase tracking-wide text-brand-700">
                  {t('expensesPage.frequentCategoriesLabel')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {frequentCategories.map((cat) => {
                    const selected = cat.category_id === categoryId;
                    const label = pickLocalizedName(
                      cat.names,
                      i18n.language,
                      cat.category_name
                    );
                    return (
                      <button
                        key={`top-${cat.category_id}`}
                        type="button"
                        onClick={() => handleSelectCategory(cat.category_id)}
                        className={cn(
                          'min-h-[44px] px-3 py-1.5 rounded-chip border text-sm font-medium inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                          selected
                            ? 'bg-brand-700 text-surface border-brand-700'
                            : 'bg-brand-50/40 text-ink-900 border-brand-600/30 hover:bg-brand-50'
                        )}
                      >
                        {GROUP_ICONS[cat.group] ?? GROUP_ICONS.other}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {groupedCategories.map(([group, items]) => (
              <div key={group} className="space-y-1.5">
                <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
                  {t(`expensesPage.groups.${group}`)}
                </div>
                <div className="flex flex-wrap gap-2">
                  {items.map((cat) => {
                    const selected = cat.category_id === categoryId;
                    const label = pickLocalizedName(
                      cat.names,
                      i18n.language,
                      cat.category_name
                    );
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
          onChange={(e) => {
            userEditedNoteRef.current = true;
            setDescription(e.target.value);
          }}
        />

        {duplicateCheck?.duplicate ? (
          <div className="rounded-card border border-amber-300 bg-amber-50 p-3 flex items-start gap-2.5 text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-semibold text-amber-900">
                {t('expensesPage.duplicateWarningTitle')}
              </div>
              <div className="text-caption text-amber-800">
                {t('expensesPage.duplicateWarningBody', {
                  message: duplicateCheck.matches[0]
                    ? `${formatINR(duplicateCheck.matches[0].amount_paise)} on ${duplicateCheck.matches[0].expense_date.slice(0, 10)}`
                    : ''
                })}
              </div>
            </div>
          </div>
        ) : null}

        <PhotoErrorBoundary
          onReset={() => {
            const qId = pendingRetryPhotoId || extractQueuedPhotoId(billPhotoUrl) || '';
            if (qId) void removeQueuedPhoto(qId);
            setLocalPreviewUrl('');
            setBillPhotoUrl('');
            setBillPhotoKey('');
            setPendingRetryPhotoId('');
            setPhotoUploadError('');
          }}
        >
          <FileUpload
            label={t('expensesPage.billPhotoLabel')}
            buttonLabel={t('expensesPage.addBillPhotoBtn')}
            capture="environment"
            error={photoUploadError || undefined}
            hint={
              compressingPhoto
                ? t('expensesPage.billPhotoCompressing')
                : pendingRetryPhotoId
                  ? t('expensesPage.photoUploadFailedNotice')
                  : undefined
            }
            previewUrl={localPreviewUrl || billPhotoUrl || null}
            onFileSelect={(file) => void handlePhotoSelect(file)}
            onClear={() => {
              const qId = pendingRetryPhotoId || extractQueuedPhotoId(billPhotoUrl) || '';
              if (qId) void removeQueuedPhoto(qId);
              setLocalPreviewUrl('');
              setBillPhotoUrl('');
              setBillPhotoKey('');
              setPendingRetryPhotoId('');
              setPhotoUploadError('');
            }}
          />
        </PhotoErrorBoundary>
      </div>
    </Sheet>
  );
}
