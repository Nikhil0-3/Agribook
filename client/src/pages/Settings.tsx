import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  Database,
  Download,
  FileSearch,
  IndianRupee,
  KeyRound,
  Languages,
  Lock,
  MapPin,
  Moon,
  Plus,
  Save,
  Shield,
  Sprout,
  Star,
  Trash2,
  Type,
  Unlock,
  User as UserIcon,
  UserMinus,
  UserPlus
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useCreateFarmUser,
  useEraseUserData,
  useFarmUsers,
  useUpdateFarmUser,
  type FarmUserItem
} from '../api/authUsers';
import { apiClient } from '../api/client';
import {
  downloadCurrentFarmExport,
  useCloseCropYear,
  useCreatePeriodLock,
  useCropYearClosings,
  usePeriodLocks,
  useUnlockPeriodLock,
  type FarmExportResult,
  type PeriodLockItem
} from '../api/farms';
import { useCycles } from '../api/plotsAndCycles';
import {
  getPlaceSourceLabel,
  useCreatePlace,
  useDeletePlace,
  usePlaceSearch,
  usePlaces,
  useSetDefaultPlace
} from '../api/weather';
import { NotificationPreferencesSection } from '../components/domain/NotificationPreferencesSection';
import { CreditProfileCard } from '../components/domain/CreditProfileCard';
import { PinFieldMap, type PinFieldSavePayload } from '../components/domain/PinFieldMap';
import { PlanAndUsageCard } from '../components/domain/PlanAndUsageCard';
import { ReferenceYieldsCard } from '../components/domain/ReferenceYieldsCard';
import {
  DeviceSecuritySection,
  PushRemindersSection
} from '../components/domain/DeviceSecuritySection';
import {
  LastResetMeta,
  ResetCredentialsModal,
  type ResetTargetUser
} from '../components/domain/ResetCredentialsModal';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Input,
  Modal,
  SectionCard,
  Select,
  Switch,
  Tabs,
  notify
} from '../components/ui';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { cn } from '../lib/cn';
import { enumLabel } from '../lib/enums';
import { setEnglishNumeralsPreference } from '../lib/format';
import { useAuthStore } from '../stores/authStore';
import { useUiStore } from '../stores/uiStore';

export const SETTINGS_TAB_ORDER = [
  'account',
  'farm',
  'money',
  'plan',
  'security',
  'notifications',
  'data'
] as const;

export type SettingsTabId = (typeof SETTINGS_TAB_ORDER)[number];

export function parseSettingsTab(raw: string | null): SettingsTabId {
  if (raw && (SETTINGS_TAB_ORDER as readonly string[]).includes(raw)) {
    return raw as SettingsTabId;
  }
  return 'account';
}

export default function Settings() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isTabLayout = useMediaQuery('(min-width: 768px)');
  const activeTab = parseSettingsTab(searchParams.get('tab'));
  const [openAccordion, setOpenAccordion] = useState<SettingsTabId | null>(activeTab);
  const currentUser = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const largeText = useUiStore((s) => s.largeText);
  const setLargeText = useUiStore((s) => s.setLargeText);
  const isOwner = currentUser?.role === 'owner';

  useEffect(() => {
    const raw = searchParams.get('tab');
    if (raw !== activeTab) {
      const next = new URLSearchParams(searchParams);
      next.set('tab', activeTab);
      setSearchParams(next, { replace: true });
    }
  }, [activeTab, searchParams, setSearchParams]);

  useEffect(() => {
    setOpenAccordion(activeTab);
  }, [activeTab]);

  const handleSelectTab = (tabId: string) => {
    const parsed = parseSettingsTab(tabId);
    const next = new URLSearchParams(searchParams);
    next.set('tab', parsed);
    setSearchParams(next);
    setOpenAccordion(parsed);
  };

  const handleToggleAccordion = (tabId: SettingsTabId) => {
    if (openAccordion === tabId) {
      setOpenAccordion(null);
      return;
    }
    handleSelectTab(tabId);
  };

  const [farmName, setFarmName] = useState(farm?.name ?? '');
  const [village, setVillage] = useState(String(farm?.village ?? ''));
  const [district, setDistrict] = useState(String(farm?.district ?? ''));
  const [areaUnit, setAreaUnit] = useState<'guntha' | 'acre' | 'hectare'>(
    ((farm as { area_unit?: 'guntha' | 'acre' | 'hectare' } | null)?.area_unit) ?? 'guntha'
  );
  const [workerSelfMark, setWorkerSelfMark] = useState(
    Boolean((farm?.settings as { worker_self_mark?: boolean } | undefined)?.worker_self_mark)
  );
  const [mandiTransportRateRs, setMandiTransportRateRs] = useState(
    String(
      ((farm?.settings as { mandi_transport_paise_per_qtl_km?: number } | undefined)
        ?.mandi_transport_paise_per_qtl_km ?? 300) / 100
    )
  );
  const [roadDistanceFactor, setRoadDistanceFactor] = useState(
    String(
      (farm?.settings as { road_distance_factor?: number } | undefined)?.road_distance_factor ?? 1.3
    )
  );
  const [orchardStartMonth, setOrchardStartMonth] = useState(
    String(
      (farm?.settings as { orchard_year_start_month?: number } | undefined)
        ?.orchard_year_start_month ?? 4
    )
  );
  const [approvalThresholdRs, setApprovalThresholdRs] = useState(
    String(
      ((farm?.settings as { expense_approval_threshold_paise?: number } | undefined)
        ?.expense_approval_threshold_paise ?? 1_000_000) / 100
    )
  );
  const [savingFarm, setSavingFarm] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'json' | 'csv' | 'xlsx' | null>(null);
  const [lastExport, setLastExport] = useState<FarmExportResult | null>(null);
  const [resetTarget, setResetTarget] = useState<ResetTargetUser | null>(null);
  const [showInactiveUsers, setShowInactiveUsers] = useState(false);
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserRole, setNewUserRole] = useState<'worker' | 'partner' | 'manager'>('worker');
  const [newUserPin, setNewUserPin] = useState('');
  const [createdPartnerInvite, setCreatedPartnerInvite] = useState<{
    name: string;
    code: string;
    expires_at: string;
  } | null>(null);
  const [toggleActiveTarget, setToggleActiveTarget] = useState<FarmUserItem | null>(null);
  const [eraseUserTarget, setEraseUserTarget] = useState<FarmUserItem | null>(null);

  const [lockScope, setLockScope] = useState<'month' | 'season' | 'year'>('month');
  const [lockLabel, setLockLabel] = useState('');
  const [lockDate, setLockDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [lockNote, setLockNote] = useState('');
  const [unlockTarget, setUnlockTarget] = useState<PeriodLockItem | null>(null);
  const [unlockReason, setUnlockReason] = useState('');

  const [closeCropYear, setCloseCropYear] = useState(() => String(new Date().getFullYear() - 1));
  const [nextCycleId, setNextCycleId] = useState('');
  const [closeYearNote, setCloseYearNote] = useState('');

  const { data: farmUsers } = useFarmUsers(isOwner);
  const createFarmUser = useCreateFarmUser();
  const updateFarmUser = useUpdateFarmUser();
  const eraseUserData = useEraseUserData();
  const { data: periodLocks } = usePeriodLocks();
  const { data: yearClosings } = useCropYearClosings();
  const { data: cycles } = useCycles();
  const createPeriodLock = useCreatePeriodLock();
  const unlockPeriodLock = useUnlockPeriodLock();
  const closeYearMutation = useCloseCropYear();
  const { data: places } = usePlaces();
  const createPlace = useCreatePlace();
  const setDefaultPlace = useSetDefaultPlace();
  const deletePlace = useDeletePlace();

  const [addOpen, setAddOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);
  const { data: searchResults } = usePlaceSearch(searchQ);

  useEffect(() => {
    if (farm) {
      setFarmName(farm.name ?? '');
      setVillage(String(farm.village ?? ''));
      setDistrict(String(farm.district ?? ''));
      setAreaUnit(
        ((farm as { area_unit?: 'guntha' | 'acre' | 'hectare' }).area_unit) ?? 'guntha'
      );
      setWorkerSelfMark(
        Boolean((farm.settings as { worker_self_mark?: boolean } | undefined)?.worker_self_mark)
      );
      setMandiTransportRateRs(
        String(
          ((farm.settings as { mandi_transport_paise_per_qtl_km?: number } | undefined)
            ?.mandi_transport_paise_per_qtl_km ?? 300) / 100
        )
      );
      setRoadDistanceFactor(
        String(
          (farm.settings as { road_distance_factor?: number } | undefined)?.road_distance_factor ??
            1.3
        )
      );
      setOrchardStartMonth(
        String(
          (farm.settings as { orchard_year_start_month?: number } | undefined)
            ?.orchard_year_start_month ?? 4
        )
      );
      setApprovalThresholdRs(
        String(
          ((farm.settings as { expense_approval_threshold_paise?: number } | undefined)
            ?.expense_approval_threshold_paise ?? 1_000_000) / 100
        )
      );
    }
  }, [farm]);

  const handleSaveFarm = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateNum = Number(mandiTransportRateRs);
    const ratePaise =
      Number.isFinite(rateNum) && rateNum >= 0 ? Math.round(rateNum * 100) : 300;
    const factorNum = Number(roadDistanceFactor);
    const clampedFactor =
      Number.isFinite(factorNum) && factorNum >= 1 && factorNum <= 5 ? factorNum : 1.3;
    const thresholdNum = Number(approvalThresholdRs);
    const thresholdPaise =
      Number.isFinite(thresholdNum) && thresholdNum >= 0 ? Math.round(thresholdNum * 100) : 1_000_000;
    setSavingFarm(true);
    try {
      await apiClient.patch('/farms/current', {
        name: farmName.trim(),
        village: village.trim(),
        district: district.trim(),
        area_unit: areaUnit,
        settings: {
          worker_self_mark: workerSelfMark,
          mandi_transport_paise_per_qtl_km: ratePaise,
          road_distance_factor: clampedFactor,
          orchard_year_start_month: Math.min(12, Math.max(1, Number(orchardStartMonth) || 4)),
          expense_approval_threshold_paise: thresholdPaise
        }
      });
      await refreshAuthContext();
      notify.success(t('settingsPage.savedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    } finally {
      setSavingFarm(false);
    }
  };

  const handleCreateLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockLabel.trim() || !lockDate) return;
    try {
      await createPeriodLock.mutateAsync({
        scope_type: lockScope,
        label: lockLabel.trim(),
        lock_date: lockDate,
        note: lockNote.trim()
      });
      notify.success(t('settingsPage.periodLockedMsg'));
      setLockLabel('');
      setLockNote('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleUnlockConfirm = async () => {
    if (!unlockTarget || unlockReason.trim().length < 2) return;
    try {
      await unlockPeriodLock.mutateAsync({ id: unlockTarget.id, reason: unlockReason.trim() });
      notify.success(t('settingsPage.periodUnlockedMsg'));
      setUnlockTarget(null);
      setUnlockReason('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleCloseYear = async (e: React.FormEvent) => {
    e.preventDefault();
    const yr = Number(closeCropYear);
    if (!Number.isInteger(yr) || yr < 2000 || yr > 2100) return;
    try {
      await closeYearMutation.mutateAsync({
        crop_year: yr,
        ...(nextCycleId ? { next_cycle_id: nextCycleId } : {}),
        ...(closeYearNote.trim() ? { note: closeYearNote.trim() } : {})
      });
      notify.success(t('settingsPage.yearEndClosedMsg', { year: yr }));
      setCloseYearNote('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleAddPlace = async (payload: {
    label: string;
    lat: number;
    lng: number;
    source?: string;
    accuracy_m?: number | null;
    is_default?: boolean;
  }) => {
    try {
      await createPlace.mutateAsync(payload);
      setAddOpen(false);
      setPinOpen(false);
      setManualLabel('');
      setManualLat('');
      setManualLng('');
      notify.success(
        payload.source === 'pinned'
          ? t('weatherPage.pinnedSavedMsg', { name: payload.label })
          : t('weatherPage.placeAddedMsg', { name: payload.label })
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleSavePinnedField = async (payload: PinFieldSavePayload) => {
    await handleAddPlace({
      label: payload.label,
      lat: payload.lat,
      lng: payload.lng,
      source: 'pinned',
      accuracy_m: payload.accuracy_m,
      is_default: true
    });
  };

  const handleDownloadExport = async (format: 'json' | 'csv' | 'xlsx') => {
    setExportingFormat(format);
    try {
      const result = await downloadCurrentFarmExport(format);
      setLastExport(result);
      notify.success(
        t('settingsPage.exportDoneMsg', {
          count: result.total_records,
          filename: result.filename
        })
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    } finally {
      setExportingFormat(null);
    }
  };

  const tabConfigs = [
    { value: 'account' as const, label: t('settingsPage.tabs.account'), icon: UserIcon },
    { value: 'farm' as const, label: t('settingsPage.tabs.farm'), icon: Sprout },
    { value: 'money' as const, label: t('settingsPage.tabs.money'), icon: IndianRupee },
    { value: 'plan' as const, label: t('settingsPage.tabs.plan'), icon: CreditCard },
    { value: 'security' as const, label: t('settingsPage.tabs.security'), icon: Shield },
    { value: 'notifications' as const, label: t('settingsPage.tabs.notifications'), icon: Bell },
    { value: 'data' as const, label: t('settingsPage.tabs.data'), icon: Database }
  ];

  const appearanceSection = (
    <SectionCard
      title={t('settingsPage.appearanceTitle')}
      subtitle={t('settingsPage.appearanceSubtitle')}
    >
        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-card border border-sand-200 bg-sand-50 px-4 py-3">
            <Moon className="w-5 h-5 text-brand-700 shrink-0 mt-2.5" aria-hidden="true" />
            <Switch
              className="flex-1"
              checked={theme === 'dark'}
              onChange={(checked) => setTheme(checked ? 'dark' : 'light')}
              label={t('settingsPage.darkModeLabel')}
              description={t('settingsPage.darkModeHint')}
            />
          </div>

          <div className="flex items-start gap-3 rounded-card border border-sand-200 bg-sand-50 px-4 py-3">
            <Type className="w-5 h-5 text-brand-700 shrink-0 mt-2.5" aria-hidden="true" />
            <Switch
              className="flex-1"
              checked={largeText}
              onChange={(checked) => setLargeText(checked)}
              label={t('settingsPage.largeTextLabel')}
              description={t('settingsPage.largeTextHint')}
            />
          </div>

          <div className="flex items-start gap-3 rounded-card border border-sand-200 bg-sand-50 px-4 py-3">
            <Languages className="w-5 h-5 text-brand-700 shrink-0 mt-2.5" aria-hidden="true" />
            <Switch
              className="flex-1"
              checked={Boolean(currentUser?.use_english_numerals)}
              onChange={async (checked) => {
                setEnglishNumeralsPreference(checked);
                useAuthStore.setState((state) => ({
                  user: state.user ? { ...state.user, use_english_numerals: checked } : null
                }));
                try {
                  await apiClient.patch('/auth/me', { use_english_numerals: checked });
                  notify.success(t('settingsPage.englishNumeralsSavedToast'));
                } catch {
                  // Revert on failure
                  const prev = !checked;
                  setEnglishNumeralsPreference(prev);
                  useAuthStore.setState((state) => ({
                    user: state.user ? { ...state.user, use_english_numerals: prev } : null
                  }));
                }
              }}
              label={t('settingsPage.englishNumeralsLabel')}
              description={t('settingsPage.englishNumeralsHint')}
            />
          </div>
        </div>
    </SectionCard>
  );

  const farmProfileSection = (
    <SectionCard title={t('settingsPage.farmSectionTitle')}>
        <form onSubmit={(e) => void handleSaveFarm(e)} className="space-y-4">
          <Input
            label={t('adminApp.cols.farmName')}
            value={farmName}
            onChange={(e) => setFarmName(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('workersPage.village')}
              value={village}
              onChange={(e) => setVillage(e.target.value)}
            />
            <Input
              label={t('adminApp.cols.district')}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            />
            <Select
              label={t('plots.areaUnit')}
              value={areaUnit}
              onChange={(e) => setAreaUnit(e.target.value as 'guntha' | 'acre' | 'hectare')}
              options={[
                { value: 'guntha', label: t('plots.unitGuntha') },
                { value: 'acre', label: t('plots.unitAcre') },
                { value: 'hectare', label: t('plots.unitHectare') }
              ]}
            />
          </div>

          <Checkbox
            label={t('settingsPage.workerSelfMarkLabel')}
            description={t('settingsPage.workerSelfMarkHint')}
            checked={workerSelfMark}
            onChange={setWorkerSelfMark}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('settingsPage.mandiTransportRateLabel')}
              hint={t('settingsPage.mandiTransportRateHint')}
              type="number"
              min="0"
              step="0.5"
              value={mandiTransportRateRs}
              onChange={(e) => setMandiTransportRateRs(e.target.value)}
            />
            <Input
              label={t('settingsPage.roadDistanceFactorLabel')}
              hint={t('settingsPage.roadDistanceFactorHint')}
              type="number"
              min="1"
              max="5"
              step="0.05"
              value={roadDistanceFactor}
              onChange={(e) => setRoadDistanceFactor(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('settingsPage.orchardStartMonthLabel')}
              hint={t('settingsPage.orchardStartMonthHint')}
              value={orchardStartMonth}
              onChange={(e) => setOrchardStartMonth(e.target.value)}
              options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => ({
                value: String(m),
                label: t(`settingsPage.months.${m}`)
              }))}
            />
            <Input
              label={t('settingsPage.approvalThresholdLabel')}
              hint={t('settingsPage.approvalThresholdHint')}
              type="number"
              min="0"
              step="100"
              value={approvalThresholdRs}
              onChange={(e) => setApprovalThresholdRs(e.target.value)}
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            loading={savingFarm}
            leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
          >
            {t('settingsPage.saveBtn')}
          </Button>
        </form>
      </SectionCard>
  );

  const placesSection = (
    <SectionCard
      title={t('settingsPage.placesTitle')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<MapPin className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setPinOpen(true)}
            >
              {t('weatherPage.pinFieldBtn')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setAddOpen(true)}
            >
              {t('weatherPage.addPlaceBtn')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {(places ?? []).map((p) => (
            <Card key={p.id} className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <MapPin className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
                  <span className="font-semibold text-ink-900">{p.label}</span>
                  <Badge
                    tone={
                      p.source === 'pinned'
                        ? 'success'
                        : p.source === 'lgd_taluka_centre'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {getPlaceSourceLabel(p.source, t)}
                  </Badge>
                  {p.is_default ? (
                    <Badge tone="success">
                      <CheckCircle2 className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                      {t('weatherPage.defaultBadge')}
                    </Badge>
                  ) : null}
                </div>
                <div className="text-caption text-ink-500 tabular-nums mt-0.5">
                  {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!p.is_default ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Star className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => void setDefaultPlace.mutateAsync(p.id)}
                  >
                    {t('weatherPage.setDefaultBtn')}
                  </Button>
                ) : null}
                {(places?.length ?? 0) > 1 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('ui.delete')}
                    onClick={() => setDeleteTarget({ id: p.id, label: p.label })}
                    leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                  />
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      </SectionCard>
  );

  const accountAndTeamSection =
    isOwner && currentUser ? (
      <SectionCard
        title={t('resetCredentials.teamSectionTitle')}
          subtitle={t('resetCredentials.teamSectionSubtitle')}
          action={
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                setNewUserName('');
                setNewUserPhone('');
                setNewUserRole('worker');
                setNewUserPin('');
                setCreatedPartnerInvite(null);
                setAddUserOpen(true);
              }}
            >
              {t('settingsPage.addUserBtn')}
            </Button>
          }
        >
          <div className="space-y-4">
            {/* Owner's own profile Reset PIN */}
            <Card variant="sand" className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
                  {t('resetCredentials.yourAccountLabel')}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-ink-900">{currentUser.name}</span>
                  <span className="text-xs text-ink-500 tabular-nums">{currentUser.phone}</span>
                  <Badge tone="success">{enumLabel(t, 'role', currentUser.role)}</Badge>
                </div>
                <LastResetMeta
                  lastReset={
                    farmUsers?.find((u) => u.id === currentUser.id)?.last_reset ??
                    currentUser.last_reset
                  }
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link to="/change-pin">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                  >
                    {t('settingsPage.changePinLinkBtn')}
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                  onClick={() =>
                    setResetTarget({
                      id: currentUser.id,
                      name: currentUser.name,
                      phone: currentUser.phone,
                      role: currentUser.role
                    })
                  }
                >
                  {t('resetCredentials.resetPinBtn')}
                </Button>
              </div>
            </Card>

            {/* Farm Partner & Team users */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
                  {t('resetCredentials.farmTeamLabel')}
                </div>
                <Checkbox
                  label={t('settingsPage.showDeactivatedUsers')}
                  checked={showInactiveUsers}
                  onChange={setShowInactiveUsers}
                />
              </div>

              {(farmUsers ?? []).filter(
                (u) => u.id !== currentUser.id && (showInactiveUsers || u.is_active)
              ).length > 0 ? (
                <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-surface">
                  {(farmUsers ?? [])
                    .filter((u) => u.id !== currentUser.id && (showInactiveUsers || u.is_active))
                    .map((member) => (
                      <div
                        key={member.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-ink-900">{member.name}</span>
                            <span className="text-xs text-ink-500 tabular-nums">{member.phone}</span>
                            <Badge tone={member.role === 'partner' ? 'info' : 'neutral'}>
                              {enumLabel(t, 'role', member.role)}
                            </Badge>
                            {!member.is_active ? (
                              <Badge tone="danger">{t('settingsPage.deactivatedBadge')}</Badge>
                            ) : null}
                          </div>
                          <div>
                            <LastResetMeta lastReset={member.last_reset} />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {member.is_active ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                              onClick={() =>
                                setResetTarget({
                                  id: member.id,
                                  name: member.name,
                                  phone: member.phone,
                                  role: member.role
                                })
                              }
                            >
                              {t('resetCredentials.resetPinBtn')}
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            leftIcon={<UserMinus className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => setToggleActiveTarget(member)}
                          >
                            {member.is_active
                              ? t('settingsPage.deactivateUserBtn')
                              : t('settingsPage.reactivateUserBtn')}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                            onClick={() => setEraseUserTarget(member)}
                          >
                            {t('settingsPage.eraseUserBtn')}
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <p className="text-sm text-ink-500">{t('settingsPage.noTeamMembers')}</p>
              )}
            </div>
          </div>
        </SectionCard>
    ) : currentUser ? (
      <SectionCard
        title={t('resetCredentials.yourAccountLabel')}
        subtitle={t('resetCredentials.teamSectionSubtitle')}
      >
        <Card variant="sand" className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-ink-900">{currentUser.name}</span>
              <span className="text-xs text-ink-500 tabular-nums">{currentUser.phone}</span>
              <Badge tone="success">{enumLabel(t, 'role', currentUser.role)}</Badge>
            </div>
            <LastResetMeta lastReset={currentUser.last_reset} />
          </div>
          <Link to="/change-pin">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
            >
              {t('settingsPage.changePinLinkBtn')}
            </Button>
          </Link>
        </Card>
      </SectionCard>
    ) : null;

  const periodLocksSection = isOwner ? (
    <SectionCard title={t('settingsPage.periodLocksTitle')} subtitle={t('settingsPage.periodLocksSubtitle')}>
          <div className="space-y-4">
            <form onSubmit={(e) => void handleCreateLock(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label={t('settingsPage.periodLockScope')}
                value={lockScope}
                onChange={(e) => setLockScope(e.target.value as 'month' | 'season' | 'year')}
                options={[
                  { value: 'month', label: 'Month' },
                  { value: 'season', label: 'Season' },
                  { value: 'year', label: 'Year' }
                ]}
              />
              <Input
                label={t('settingsPage.periodLockDate')}
                type="date"
                value={lockDate}
                onChange={(e) => setLockDate(e.target.value)}
                required
              />
              <Input
                label={t('settingsPage.periodLockLabel')}
                placeholder="Nov 2026 / Kharif 2026"
                value={lockLabel}
                onChange={(e) => setLockLabel(e.target.value)}
                required
              />
              <Input
                label={t('settingsPage.periodLockNote')}
                value={lockNote}
                onChange={(e) => setLockNote(e.target.value)}
              />
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={createPeriodLock.isPending}
                  leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
                >
                  {t('settingsPage.lockPeriodBtn')}
                </Button>
              </div>
            </form>

            {periodLocks && periodLocks.length > 0 ? (
              <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-sand-50">
                {periodLocks.map((lock) => (
                  <div
                    key={lock.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-ink-900">{lock.label}</span>
                        <Badge tone={lock.is_active ? 'warning' : 'neutral'}>
                          {lock.is_active
                            ? t('settingsPage.activeBadge')
                            : t('settingsPage.unlockedBadge')}
                        </Badge>
                        <Badge tone="neutral">{enumLabel(t, 'scopeType', lock.scope_type)}</Badge>
                      </div>
                      <div className="text-caption text-ink-500 tabular-nums">
                        {t('settingsPage.periodLockDate')}: {lock.lock_date.slice(0, 10)}
                        {lock.unlock_reason ? ` • ${lock.unlock_reason}` : ''}
                      </div>
                    </div>
                    {lock.is_active ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leftIcon={<Unlock className="w-3.5 h-3.5" aria-hidden="true" />}
                        onClick={() => {
                          setUnlockTarget(lock);
                          setUnlockReason('');
                        }}
                      >
                        {t('settingsPage.unlockPeriodBtn')}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </SectionCard>
  ) : null;

  const yearEndClosingSection = isOwner ? (
    <SectionCard title={t('settingsPage.yearEndCloseTitle')} subtitle={t('settingsPage.yearEndCloseHint')}>
          <div className="space-y-4">
            <form onSubmit={(e) => void handleCloseYear(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label={t('settingsPage.yearEndCropYearLabel')}
                type="number"
                min="2000"
                max="2100"
                value={closeCropYear}
                onChange={(e) => setCloseCropYear(e.target.value)}
                required
              />
              <Select
                label={t('settingsPage.yearEndNextCycleLabel')}
                value={nextCycleId}
                onChange={(e) => setNextCycleId(e.target.value)}
                options={[
                  { value: '', label: '—' },
                  ...(cycles ?? [])
                    .filter((c) => c.status !== 'settled')
                    .map((c) => ({
                      value: c.id,
                      label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
                    }))
                ]}
              />
              <div className="sm:col-span-2">
                <Input
                  label={t('settingsPage.periodLockNote')}
                  value={closeYearNote}
                  onChange={(e) => setCloseYearNote(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  loading={closeYearMutation.isPending}
                  leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
                >
                  {t('settingsPage.yearEndCloseBtn')}
                </Button>
              </div>
            </form>

            {yearClosings && yearClosings.length > 0 ? (
              <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-sand-50">
                {yearClosings.map((yc) => (
                  <div key={yc.id} className="p-3 text-sm space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink-900">
                        {t('orchard.colYear')} {yc.crop_year}
                      </span>
                      <span className="text-caption text-ink-500 tabular-nums">
                        {yc.lock_date.slice(0, 10)}
                      </span>
                    </div>
                    {yc.note ? <div className="text-caption text-ink-600">{yc.note}</div> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </SectionCard>
  ) : null;

  const exportSection = isOwner ? (
    <SectionCard title={t('settingsPage.exportSectionTitle')}>
          <div className="space-y-4">
            <p className="text-sm text-ink-600">{t('settingsPage.exportHint')}</p>
            <p className="text-xs text-brand-800 font-medium">
              {t('settingsPage.exportAuditIncludedNote')}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="primary"
                loading={exportingFormat === 'json'}
                disabled={exportingFormat !== null}
                leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleDownloadExport('json')}
              >
                {t('settingsPage.exportJsonBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                loading={exportingFormat === 'csv'}
                disabled={exportingFormat !== null}
                leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleDownloadExport('csv')}
              >
                {t('settingsPage.exportCsvBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                loading={exportingFormat === 'xlsx'}
                disabled={exportingFormat !== null}
                leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleDownloadExport('xlsx')}
              >
                {t('settingsPage.exportExcelBtn')}
              </Button>
            </div>

            {lastExport ? (
              <div className="rounded-card border border-sand-200 bg-sand-50 p-3.5 text-xs space-y-2">
                <div className="font-semibold text-ink-900">
                  {t('settingsPage.exportSummaryTitle', {
                    count: lastExport.total_records,
                    filename: lastExport.filename
                  })}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-ink-700 tabular-nums">
                  <span>{t('settingsPage.exportCountCycles', { count: lastExport.counts.cycles })}</span>
                  <span>{t('settingsPage.exportCountExpenses', { count: lastExport.counts.expenses })}</span>
                  <span>{t('settingsPage.exportCountSales', { count: lastExport.counts.sales })}</span>
                  <span>{t('settingsPage.exportCountAttendance', { count: lastExport.counts.attendance })}</span>
                  <span>{t('settingsPage.exportCountPayments', { count: lastExport.counts.worker_payments })}</span>
                  <span>{t('settingsPage.exportCountLedger', { count: lastExport.counts.ledger_entries })}</span>
                  <span>{t('settingsPage.exportCountSprays', { count: lastExport.counts.sprays })}</span>
                  <span>{t('settingsPage.exportCountAudit', { count: lastExport.counts.audit ?? 0 })}</span>
                </div>
              </div>
            ) : null}
          </div>
        </SectionCard>
  ) : null;

  const securityLinksSection = (
    <SectionCard
      title={t('farmAuditPage.securityLinksTitle')}
      subtitle={t('farmAuditPage.securityLinksSubtitle')}
    >
        <div className="flex flex-wrap gap-3">
          {isOwner ? (
            <>
              <Link to="/audit">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<FileSearch className="w-4 h-4" aria-hidden="true" />}
                >
                  {t('farmAuditPage.openAuditLink')}
                </Button>
              </Link>
              <Link to="/operations">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Activity className="w-4 h-4" aria-hidden="true" />}
                >
                  {t('operationsPage.openHealthLink')}
                </Button>
              </Link>
            </>
          ) : null}
          <Link to="/permissions">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Shield className="w-4 h-4" aria-hidden="true" />}
            >
              {t('farmAuditPage.openPermissionsLink')}
            </Button>
          </Link>
          <Link to="/research">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<ClipboardCheck className="w-4 h-4" aria-hidden="true" />}
            >
              {t('researchPage.openLinkBtn')}
            </Button>
          </Link>
        </div>
      </SectionCard>
  );

  const renderTabContent = (tabId: SettingsTabId) => {
    switch (tabId) {
      case 'account':
        return (
          <>
            {accountAndTeamSection}
            {appearanceSection}
          </>
        );
      case 'farm':
        return (
          <>
            {farmProfileSection}
            {placesSection}
            {isOwner ? <ReferenceYieldsCard /> : null}
          </>
        );
      case 'money':
        return (
          <>
            {periodLocksSection}
            {yearEndClosingSection}
          </>
        );
      case 'plan':
        return (
          <>
            {isOwner ? <PlanAndUsageCard /> : null}
            {isOwner ? <CreditProfileCard /> : null}
          </>
        );
      case 'security':
        return <DeviceSecuritySection showPush={false} />;
      case 'notifications':
        return (
          <>
            <PushRemindersSection />
            <NotificationPreferencesSection />
          </>
        );
      case 'data':
        return (
          <>
            {exportSection}
            {securityLinksSection}
          </>
        );
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader title={t('settingsPage.title')} subtitle={t('settingsPage.subtitle')} />

      {isTabLayout ? (
        <div className="space-y-5">
          <Tabs
            items={tabConfigs.map((tab) => ({ value: tab.value, label: tab.label }))}
            value={activeTab}
            onChange={handleSelectTab}
            ariaLabel={t('settingsPage.tabsLabel')}
          />
          <div role="tabpanel" className="space-y-6">
            {renderTabContent(activeTab)}
          </div>
        </div>
      ) : (
        <div className="space-y-3" data-testid="settings-mobile-accordion">
          {tabConfigs.map((tab) => {
            const Icon = tab.icon;
            const isOpen = openAccordion === tab.value;
            return (
              <div
                key={tab.value}
                className="rounded-card border border-sand-200 bg-surface overflow-hidden shadow-card"
              >
                <button
                  type="button"
                  id={`settings-acc-btn-${tab.value}`}
                  data-testid={`settings-acc-${tab.value}`}
                  aria-expanded={isOpen}
                  aria-controls={`settings-acc-panel-${tab.value}`}
                  onClick={() => handleToggleAccordion(tab.value)}
                  className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left font-semibold text-ink-900 hover:bg-sand-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-inset"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'w-4 h-4 text-ink-500 shrink-0 transition-transform duration-150',
                      isOpen && 'rotate-180'
                    )}
                    aria-hidden="true"
                  />
                </button>
                {isOpen ? (
                  <div
                    id={`settings-acc-panel-${tab.value}`}
                    role="region"
                    aria-labelledby={`settings-acc-btn-${tab.value}`}
                    className="border-t border-sand-200 p-3 space-y-5 bg-sand-50/40"
                  >
                    {renderTabContent(tab.value)}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('weatherPage.addPlaceBtn')}
        size="md"
      >
        <div className="space-y-4">
          <Input
            label={t('weatherPage.searchPlaceLabel')}
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Pune, Nashik, Baramati..."
          />
          <div className="max-h-44 overflow-y-auto border border-sand-200 rounded divide-y divide-sand-200">
            {(searchResults ?? []).map((item, idx) => (
              <button
                key={`${item.name}-${idx}`}
                type="button"
                onClick={() =>
                  void handleAddPlace({
                    label: item.name,
                    lat: item.lat,
                    lng: item.lng,
                    source: item.source,
                    accuracy_m: item.accuracy_m ?? null
                  })
                }
                className="w-full text-left px-3 py-2 hover:bg-sand-50 flex items-center justify-between text-sm gap-2"
              >
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span>
                    {item.name}
                    {item.state ? `, ${item.state}` : ''}
                  </span>
                  <Badge
                    tone={
                      item.source === 'pinned'
                        ? 'success'
                        : item.source === 'lgd_taluka_centre' || item.approx
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {getPlaceSourceLabel(item.source, t)}
                  </Badge>
                </span>
                <span className="text-xs text-ink-500 tabular-nums">
                  {item.lat.toFixed(2)}, {item.lng.toFixed(2)}
                </span>
              </button>
            ))}
          </div>

          <div className="border-t border-sand-200 pt-3 space-y-3">
            <Input
              label={t('weatherPage.placeNameLabel')}
              value={manualLabel}
              onChange={(e) => setManualLabel(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Latitude"
                type="number"
                step="any"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
              />
              <Input
                label="Longitude"
                type="number"
                step="any"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
              />
            </div>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                const lat = Number(manualLat);
                const lng = Number(manualLng);
                if (!manualLabel.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
                void handleAddPlace({ label: manualLabel.trim(), lat, lng });
              }}
            >
              {t('weatherPage.saveManualPlaceBtn')}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title={t('weatherPage.pinModalTitle')}
        size="lg"
      >
        {pinOpen ? (
          <PinFieldMap
            initialLat={places?.find((p) => p.is_default)?.lat ?? places?.[0]?.lat}
            initialLng={places?.find((p) => p.is_default)?.lng ?? places?.[0]?.lng}
            defaultLabel={
              village
                ? `${village} (${t('weatherPage.pinFieldDefaultLabel')})`
                : t('weatherPage.pinFieldDefaultLabel')
            }
            saving={createPlace.isPending}
            onSave={handleSavePinnedField}
            onCancel={() => setPinOpen(false)}
          />
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          void deletePlace.mutateAsync(deleteTarget.id).then(() => {
            notify.success(t('settingsPage.placeDeletedMsg'));
            setDeleteTarget(null);
          });
        }}
        title={t('settingsPage.deletePlaceTitle')}
        consequence={t('settingsPage.deletePlaceBody', { name: deleteTarget?.label ?? '' })}
        destructive
      />

      <ResetCredentialsModal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        target={resetTarget}
        mode="pin"
        endpointMode="auth"
        isSelf={Boolean(resetTarget && currentUser && resetTarget.id === currentUser.id)}
      />

      <Modal
        open={addUserOpen}
        onClose={() => setAddUserOpen(false)}
        title={t('settingsPage.addUserTitle')}
        size="md"
      >
        {createdPartnerInvite ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-700">
              {t('settingsPage.partnerInviteCreatedBody', { name: createdPartnerInvite.name })}
            </p>
            <div className="rounded-card border border-brand-600/30 bg-brand-50 p-4 text-center space-y-1">
              <div className="text-xs uppercase font-semibold text-brand-800">
                {t('auth.inviteCodeLabel')}
              </div>
              <div className="text-3xl font-bold tracking-[0.2em] text-brand-900 tabular-nums">
                {createdPartnerInvite.code}
              </div>
            </div>
            <Button variant="primary" className="w-full" onClick={() => setAddUserOpen(false)}>
              {t('common.close')}
            </Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void createFarmUser
                .mutateAsync({
                  name: newUserName.trim(),
                  phone: newUserPhone.trim(),
                  role: newUserRole,
                  ...(newUserRole !== 'partner' ? { pin: newUserPin.trim() } : {})
                })
                .then((created) => {
                  notify.success(t('settingsPage.userCreatedMsg'));
                  if (created.invite) {
                    setCreatedPartnerInvite({
                      name: created.name,
                      code: created.invite.code,
                      expires_at: created.invite.expires_at
                    });
                  } else {
                    setAddUserOpen(false);
                  }
                })
                .catch((err) => {
                  notify.error(err instanceof Error ? err.message : t('plots.loadError'));
                });
            }}
            className="space-y-4"
          >
            <Input
              label={t('workersPage.name')}
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              required
            />
            <Input
              label={t('auth.phoneLabel')}
              value={newUserPhone}
              onChange={(e) => setNewUserPhone(e.target.value)}
              placeholder="98XXXXXXXX"
              required
            />
            <Select
              label={t('settingsPage.userRoleLabel')}
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as 'worker' | 'partner' | 'manager')}
              options={[
                { value: 'worker', label: t('common.workerRole') },
                { value: 'partner', label: t('common.partnerRole') },
                { value: 'manager', label: t('settingsPage.managerRoleLabel') }
              ]}
            />
            {newUserRole !== 'partner' ? (
              <Input
                label={t('auth.pinLabel')}
                inputMode="numeric"
                maxLength={4}
                value={newUserPin}
                onChange={(e) => setNewUserPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4-digit PIN"
                required
              />
            ) : (
              <p className="text-xs text-ink-500">{t('settingsPage.partnerInviteNotice')}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAddUserOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={createFarmUser.isPending}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleActiveTarget)}
        onClose={() => setToggleActiveTarget(null)}
        loading={updateFarmUser.isPending}
        onConfirm={() => {
          if (!toggleActiveTarget) return;
          const nextActive = !toggleActiveTarget.is_active;
          void updateFarmUser
            .mutateAsync({ userId: toggleActiveTarget.id, patch: { is_active: nextActive } })
            .then(() => {
              notify.success(
                nextActive ? t('settingsPage.userReactivatedMsg') : t('settingsPage.userDeactivatedMsg')
              );
              setToggleActiveTarget(null);
            })
            .catch((err) => {
              notify.error(err instanceof Error ? err.message : t('plots.loadError'));
            });
        }}
        title={
          toggleActiveTarget?.is_active
            ? t('settingsPage.deactivateConfirmTitle', { name: toggleActiveTarget?.name ?? '' })
            : t('settingsPage.reactivateConfirmTitle', { name: toggleActiveTarget?.name ?? '' })
        }
        consequence={
          toggleActiveTarget?.is_active
            ? t('settingsPage.deactivateConfirmBody')
            : t('settingsPage.reactivateConfirmBody')
        }
        confirmLabel={
          toggleActiveTarget?.is_active
            ? t('settingsPage.deactivateUserBtn')
            : t('settingsPage.reactivateUserBtn')
        }
        destructive={Boolean(toggleActiveTarget?.is_active)}
      />

      <ConfirmDialog
        open={Boolean(eraseUserTarget)}
        onClose={() => setEraseUserTarget(null)}
        loading={eraseUserData.isPending}
        requireTypedText="DELETE"
        onConfirm={() => {
          if (!eraseUserTarget) return;
          void eraseUserData
            .mutateAsync({
              userId: eraseUserTarget.id,
              reason: 'Owner requested user data erasure from Settings'
            })
            .then(() => {
              notify.success(t('settingsPage.userErasedMsg'));
              setEraseUserTarget(null);
            })
            .catch((err) => {
              notify.error(err instanceof Error ? err.message : t('plots.loadError'));
            });
        }}
        title={t('settingsPage.eraseConfirmTitle', { name: eraseUserTarget?.name ?? '' })}
        consequence={t('settingsPage.eraseConfirmBody')}
        confirmLabel={t('settingsPage.eraseUserBtn')}
        destructive
      />

      <Modal
        open={Boolean(unlockTarget)}
        onClose={() => setUnlockTarget(null)}
        title={t('settingsPage.unlockPeriodTitle')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setUnlockTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={unlockPeriodLock.isPending}
              disabled={unlockReason.trim().length < 2}
              onClick={() => void handleUnlockConfirm()}
            >
              {t('settingsPage.unlockPeriodBtn')}
            </Button>
          </div>
        }
      >
        <Input
          label={t('settingsPage.unlockPeriodReasonLabel')}
          value={unlockReason}
          onChange={(e) => setUnlockReason(e.target.value)}
          required
        />
      </Modal>
    </div>
  );
}
