import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { parseSpokenSaleTranscript } from '../../lib/voiceParser';
import { useCyclePartnerships } from '../../api/partnerships';
import { useCycles } from '../../api/plotsAndCycles';
import {
  DEDUCTION_TYPES,
  useCreateSale,
  type DeductionType,
  type SaleDeductionItem
} from '../../api/salesAndReceivables';
import { useSprays } from '../../api/sprays';
import { cn } from '../../lib/cn';
import { formatINR } from '../../lib/money';
import { recordEntryTiming } from '../../lib/researchMetrics';
import { useSeasonFilter } from '../../lib/season';
import { ApiClientError, useAuthStore } from '../../stores/authStore';
import {
  Button,
  DateField,
  Input,
  MoneyInput,
  NumberInput,
  Select,
  Sheet,
  VoiceMicButton,
  notify
} from '../ui';

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface SaleEntrySheetProps {
  open: boolean;
  onClose: () => void;
  lockedCycleId?: string;
  lockedCycleHasPartnership?: boolean;
}

export function SaleEntrySheet({
  open,
  onClose,
  lockedCycleId,
  lockedCycleHasPartnership
}: SaleEntrySheetProps) {
  const { t, i18n } = useTranslation();
  const openStartedAtRef = useRef<number>(Date.now());
  const { season } = useSeasonFilter();
  const currentUser = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);

  const { data: cycles } = useCycles(season);
  const createSale = useCreateSale();

  const [cycleId, setCycleId] = useState(lockedCycleId ?? '');
  const [saleDate, setSaleDate] = useState(todayYmd);
  const [buyerName, setBuyerName] = useState('');
  const [buyerType, setBuyerType] = useState<'trader' | 'mandi' | 'direct' | 'export'>('trader');
  const [lotNo, setLotNo] = useState('');
  const [grade, setGrade] = useState<'A' | 'B' | 'other'>('A');
  const [vehicleNo, setVehicleNo] = useState('');
  const [quantity, setQuantity] = useState<number>(0);
  const [unit, setUnit] = useState('kg');
  const [ratePaise, setRatePaise] = useState<number | null>(null);
  const [deductions, setDeductions] = useState<SaleDeductionItem[]>([]);
  const [receivedByUserId, setReceivedByUserId] = useState('');
  const [clientUuid, setClientUuid] = useState(makeUuid);
  const [submitError, setSubmitError] = useState<{
    code: string;
    message: string;
    safeHarvestDate?: string;
  } | null>(null);
  const wasOpenRef = useRef(false);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const userEditedBuyerRef = useRef(false);
  const userEditedQtyRef = useRef(false);
  const userEditedRateRef = useRef(false);

  const selectedCycle = useMemo(
    () => cycles?.find((c) => c.id === cycleId) ?? null,
    [cycles, cycleId]
  );
  const hasPartnership = Boolean(
    lockedCycleId ? lockedCycleHasPartnership : selectedCycle?.has_partnership
  );

  const { data: partners } = useCyclePartnerships(
    cycleId || undefined,
    open && hasPartnership
  );
  const { data: cycleSprays } = useSprays(open && cycleId ? cycleId : undefined);
  const activePartner = useMemo(
    () => partners?.find((p) => p.status !== 'closed') ?? null,
    [partners]
  );

  const activePhiSpray = useMemo(() => {
    if (!cycleSprays || cycleSprays.length === 0) return null;
    const activeList = cycleSprays.filter(
      (s) => s.status !== 'void' && s.is_phi_active && saleDate >= s.applied_on && saleDate < s.safe_harvest_date
    );
    if (activeList.length === 0) return null;
    return activeList.sort((a, b) => b.safe_harvest_date.localeCompare(a.safe_harvest_date))[0] ?? null;
  }, [cycleSprays, saleDate]);

  const ownerId = typeof farm?.owner_user_id === 'string' ? farm.owner_user_id : '';
  const farmerUserId = ownerId || currentUser?.id || '';

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      openStartedAtRef.current = Date.now();
      setCycleId(
        lockedCycleId || cycles?.find((c) => c.status !== 'settled')?.id || cycles?.[0]?.id || ''
      );
      setSaleDate(todayYmd());
      setBuyerName('');
      setBuyerType('trader');
      setLotNo('');
      setGrade('A');
      setVehicleNo('');
      setQuantity(0);
      setUnit('kg');
      setRatePaise(null);
      setDeductions([]);
      setReceivedByUserId(farmerUserId);
      setClientUuid(makeUuid());
      setSubmitError(null);
      userEditedBuyerRef.current = false;
      userEditedQtyRef.current = false;
      userEditedRateRef.current = false;
    }
    // Intentionally omit `cycles` and `farmerUserId`: background refetches while the sheet is
    // open must not discard the user's unsaved form values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lockedCycleId]);

  useEffect(() => {
    if (!open || cycleId) return;
    const fallbackCycleId =
      lockedCycleId || cycles?.find((c) => c.status !== 'settled')?.id || cycles?.[0]?.id || '';
    if (fallbackCycleId) {
      setCycleId(fallbackCycleId);
    }
  }, [open, cycleId, lockedCycleId, cycles]);

  useEffect(() => {
    if (!hasPartnership && farmerUserId) {
      setReceivedByUserId(farmerUserId);
    }
  }, [hasPartnership, farmerUserId]);

  const grossPaise = Math.round((Number(quantity) || 0) * (ratePaise ?? 0));
  const deductionsTotalPaise = deductions.reduce((sum, d) => sum + (d.amount_paise || 0), 0);
  const netPaise = grossPaise - deductionsTotalPaise;

  const partnerReceived = Boolean(
    activePartner && receivedByUserId === activePartner.partner_user_id
  );
  const partnerSharePaise = activePartner
    ? Math.floor((Math.max(0, netPaise) * activePartner.revenue_share_pct) / 100)
    : 0;

  const handleAddDeduction = () => {
    setDeductions((prev) => [...prev, { type: 'transport', amount_paise: 0, note: '' }]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!cycleId || quantity <= 0 || !ratePaise || ratePaise <= 0 || netPaise <= 0) {
      notify.error(t('salesPage.netSaleLabel'));
      return;
    }

    try {
      const created = await createSale.mutateAsync({
        client_uuid: clientUuid,
        cycle_id: cycleId,
        plot_id: selectedCycle?.plot_id ?? null,
        sale_date: saleDate,
        buyer_name: buyerName.trim(),
        buyer_type: buyerType,
        lot_no: lotNo.trim(),
        grade,
        vehicle_no: vehicleNo.trim(),
        quantity,
        unit,
        rate_paise: ratePaise,
        deductions,
        received_by_user_id: hasPartnership
          ? receivedByUserId || farmerUserId
          : farmerUserId
      });
      notify.success(t('salesPage.savedMsg'));
      recordEntryTiming({
        operation: 'sale',
        startedAtMs: openStartedAtRef.current,
        offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
        language: i18n.language
      });
      if (created.phi_warning) {
        notify.info(
          t('salesPage.phiSaleWarningToast', {
            chemical: created.phi_warning.chemical_name,
            date: created.phi_warning.safe_harvest_date
          })
        );
      }
      onClose();
    } catch (err) {
      const normalized =
        err instanceof ApiClientError
          ? err
          : new ApiClientError(
              'REQUEST_FAILED',
              err && typeof err === 'object' && 'message' in err
                ? String((err as { message: unknown }).message)
                : t('plots.loadError')
            );
      const safeHarvestDate = normalized.fields?.safe_harvest_date;
      setSubmitError({
        code: normalized.code,
        message: normalized.message,
        safeHarvestDate
      });
      notify.error(`${normalized.code}: ${normalized.message}`);
      window.requestAnimationFrame(() => {
        errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('salesPage.addSale')}
      className="max-w-2xl"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!cycleId || quantity <= 0 || !ratePaise || netPaise <= 0}
            loading={createSale.isPending}
            onClick={(e) => void handleSave(e)}
          >
            {t('salesPage.saveSale')}
          </Button>
        </div>
      }
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
        <VoiceMicButton
          variant="primary"
          active={open}
          hint={t('voice.speakHintSale')}
          testId="sale-voice-speak-btn"
          onTranscriptFinal={(transcript) => {
            const parsed = parseSpokenSaleTranscript(transcript);
            if (parsed.buyerName && (!buyerName.trim() || !userEditedBuyerRef.current)) {
              setBuyerName(parsed.buyerName);
            }
            if (parsed.quantity !== null && (quantity <= 0 || !userEditedQtyRef.current)) {
              setQuantity(parsed.quantity);
            }
            if (parsed.unit) {
              setUnit(parsed.unit);
            }
            if (parsed.rateRupees !== null && (!ratePaise || !userEditedRateRef.current)) {
              setRatePaise(Math.round(parsed.rateRupees * 100));
            }
          }}
        />

        {activePhiSpray ? (
          <div
            role="status"
            className="rounded-card border border-amber-600/30 bg-amber-50 px-3.5 py-3 text-sm text-amber-900 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold break-words">
                {t('salesPage.phiWarningBanner', {
                  chemical: activePhiSpray.chemical_name,
                  date: activePhiSpray.safe_harvest_date
                })}
              </div>
              <div className="text-xs text-amber-800">
                {t('salesPage.phiSafeDateNote', { date: activePhiSpray.safe_harvest_date })}
              </div>
            </div>
          </div>
        ) : null}

        {submitError ? (
          <div
            ref={errorBannerRef}
            role="alert"
            className="rounded-card border border-red-600/30 bg-red-50 px-3.5 py-3 text-sm text-red-700 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <div className="font-semibold break-words">
                <span className="font-mono text-xs mr-1.5 px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                  {submitError.code}
                </span>
                {submitError.message}
              </div>
              {submitError.safeHarvestDate ? (
                <div className="text-xs font-semibold text-red-700">
                  {t('salesPage.phiSafeDateNote', { date: submitError.safeHarvestDate })}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {!lockedCycleId ? (
          <Select
            label={t('salesPage.cycleLabel')}
            value={cycleId}
            onChange={(e) => {
              setCycleId(e.target.value);
              setSubmitError(null);
            }}
            options={(cycles ?? [])
              .filter((c) => c.status !== 'settled')
              .map((c) => ({
                value: c.id,
                label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
              }))}
          />
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <DateField
            label={t('salesPage.saleDate')}
            value={saleDate}
            onChange={(val) => {
              setSaleDate(val);
              setSubmitError(null);
            }}
          />
          <Select
            label={t('salesPage.grade')}
            value={grade}
            onChange={(e) => setGrade(e.target.value as 'A' | 'B' | 'other')}
            options={[
              { value: 'A', label: 'Grade A' },
              { value: 'B', label: 'Grade B' },
              { value: 'other', label: 'Other' }
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Input
              label={t('salesPage.buyerName')}
              placeholder={t('salesPage.buyerPlaceholder')}
              value={buyerName}
              onChange={(e) => {
                userEditedBuyerRef.current = true;
                setBuyerName(e.target.value);
              }}
            />
            <VoiceMicButton
              active={open}
              testId="sale-buyer-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setBuyerName(trimmed);
              }}
            />
          </div>
          <Select
            label={t('salesPage.buyerType')}
            value={buyerType}
            onChange={(e) =>
              setBuyerType(e.target.value as 'trader' | 'mandi' | 'direct' | 'export')
            }
            options={[
              { value: 'trader', label: 'Trader' },
              { value: 'mandi', label: 'Mandi' },
              { value: 'direct', label: 'Direct' },
              { value: 'export', label: 'Export' }
            ]}
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <NumberInput
            label={t('salesPage.quantity')}
            min={0}
            step="0.5"
            value={quantity}
            onChange={(e) => {
              userEditedQtyRef.current = true;
              setQuantity(Number(e.target.value) || 0);
            }}
          />
          <Select
            label={t('salesPage.unit')}
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            options={[
              { value: 'kg', label: 'kg' },
              { value: 'quintal', label: 'quintal' },
              { value: 'tonne', label: 'tonne' },
              { value: 'dozen', label: 'dozen' }
            ]}
          />
          <MoneyInput
            label={t('salesPage.ratePerUnit')}
            valuePaise={ratePaise}
            onChangePaise={(p) => {
              userEditedRateRef.current = true;
              setRatePaise(p);
            }}
          />
        </div>

        {/* Live Gross & Largest Net + Amber Deductions */}
        <div className="rounded-card border border-sand-200 bg-sand-50 p-4 space-y-2 text-center">
          <div className="text-caption text-ink-500">
            {t('salesPage.grossLabel')}:{' '}
            <span className="font-semibold text-ink-900 tabular-nums">
              {formatINR(grossPaise)}
            </span>
          </div>
          <div className="text-caption uppercase tracking-wide text-ink-500 pt-1">
            {t('salesPage.netSaleLabel')}
          </div>
          <div
            className={`text-3xl font-bold tabular-nums ${
              netPaise > 0 ? 'text-brand-800' : 'text-red-600'
            }`}
          >
            {formatINR(netPaise)}
          </div>
          <div className="text-sm font-semibold tabular-nums text-amber-600">
            {t('salesPage.totalDeductions')}: -{formatINR(deductionsTotalPaise)}
          </div>
        </div>

        {/* Deductions Section (starts empty) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-ink-900">
              {t('salesPage.deductionsTitle')}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={handleAddDeduction}
            >
              {t('salesPage.addDeduction')}
            </Button>
          </div>

          {deductions.map((ded, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-sand-200 bg-surface p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
            >
              <div className="sm:col-span-4">
                <Select
                  label={t('salesPage.deductionType')}
                  value={ded.type}
                  onChange={(e) => {
                    const nextType = e.target.value as DeductionType;
                    setDeductions((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, type: nextType } : d))
                    );
                  }}
                  options={DEDUCTION_TYPES.map((dt) => ({
                    value: dt,
                    label: t(`salesPage.deductionTypes.${dt}`)
                  }))}
                />
              </div>
              <div className="sm:col-span-3">
                <MoneyInput
                  label={t('salesPage.deductionAmount')}
                  valuePaise={ded.amount_paise}
                  onChangePaise={(p) =>
                    setDeductions((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, amount_paise: p ?? 0 } : d))
                    )
                  }
                />
              </div>
              <div className="sm:col-span-4 space-y-1.5">
                <Input
                  label={t('salesPage.deductionNote')}
                  value={ded.note ?? ''}
                  onChange={(e) =>
                    setDeductions((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, note: e.target.value } : d))
                    )
                  }
                />
                <VoiceMicButton
                  active={open}
                  testId={`sale-voice-mic-btn-${idx}`}
                  onTranscriptFinal={(transcript) => {
                    const trimmed = transcript.trim();
                    if (!trimmed) return;
                    setDeductions((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, note: trimmed } : d))
                    );
                  }}
                />
              </div>
              <div className="sm:col-span-1 flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t('salesPage.removeDeduction')}
                  onClick={() => setDeductions((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* Who received the money (shown only on partnered cycles) */}
        {hasPartnership && activePartner ? (
          <div className="space-y-2">
            <div className="text-sm font-medium text-ink-900">
              {t('salesPage.whoReceivedLabel')}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setReceivedByUserId(farmerUserId)}
                className={cn(
                  'min-h-[48px] rounded-card border px-3 py-2 text-sm font-semibold transition-colors',
                  !partnerReceived
                    ? 'bg-brand-700 text-surface border-brand-700'
                    : 'bg-surface text-ink-900 border-sand-200 hover:bg-sand-50'
                )}
              >
                {t('expensesPage.farmerOption')}
              </button>
              <button
                type="button"
                onClick={() => setReceivedByUserId(activePartner.partner_user_id)}
                className={cn(
                  'min-h-[48px] rounded-card border px-3 py-2 text-sm font-semibold transition-colors',
                  partnerReceived
                    ? 'bg-brand-700 text-surface border-brand-700'
                    : 'bg-surface text-ink-900 border-sand-200 hover:bg-sand-50'
                )}
              >
                {activePartner.partner_name}
              </button>
            </div>
            {netPaise > 0 ? (
              <p className="text-caption font-medium text-ink-700">
                {partnerReceived
                  ? t('salesPage.partnerReceivedHint', {
                      share: formatINR(partnerSharePaise),
                      full: formatINR(netPaise)
                    })
                  : t('salesPage.farmerReceivedHint', {
                      pct: activePartner.revenue_share_pct,
                      share: formatINR(partnerSharePaise)
                    })}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('salesPage.lotNo')}
            value={lotNo}
            onChange={(e) => setLotNo(e.target.value)}
          />
          <Input
            label={t('salesPage.vehicleNo')}
            value={vehicleNo}
            onChange={(e) => setVehicleNo(e.target.value)}
          />
        </div>
      </form>
    </Sheet>
  );
}
