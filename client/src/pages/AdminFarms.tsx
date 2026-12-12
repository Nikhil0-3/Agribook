import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  KeyRound,
  Lock,
  Plus,
  Search,
  ExternalLink
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useAdminFarms,
  useAdminUsersByPhone,
  useCreateAdminFarm,
  useImpersonateUser,
  useUpdateAdminFarm,
  type AdminFarmListItem,
  type CreateAdminFarmResult
} from '../api/admin';
import {
  LastResetMeta,
  ResetCredentialsModal,
  type ResetTargetUser
} from '../components/domain/ResetCredentialsModal';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  SectionCard,
  Select,
  Table,
  Textarea,
  notify,
  type TableColumn
} from '../components/ui';
import { getFirstAccessibleRoute } from '../lib/permissions';
import { enumLabel } from '../lib/enums';
import { formatDate, formatNumber } from '../lib/format';
import { useAuthStore } from '../stores/authStore';

export default function AdminFarms() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const startImpersonation = useAuthStore((s) => s.startImpersonation);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [districtFilter, setDistrictFilter] = useState('');
  const [phoneLookup, setPhoneLookup] = useState('');
  const [resetState, setResetState] = useState<{
    target: ResetTargetUser;
    mode: 'pin' | 'password';
  } | null>(null);

  // Create farm wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [farmName, setFarmName] = useState('');
  const [district, setDistrict] = useState('');
  const [village, setVillage] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [language, setLanguage] = useState<'mr' | 'hi' | 'en'>('mr');
  const [plan, setPlan] = useState('pro');
  const [createdResult, setCreatedResult] = useState<CreateAdminFarmResult | null>(null);

  // Suspend confirm
  const [suspendTarget, setSuspendTarget] = useState<AdminFarmListItem | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<{
    userId: string;
    label: string;
  } | null>(null);
  const [impersonateReason, setImpersonateReason] = useState('');

  const { data: farmsResp, isLoading, isError, refetch } = useAdminFarms({
    search: search.trim() || undefined,
    status: statusFilter,
    district: districtFilter.trim() || undefined
  });

  const createFarmMutation = useCreateAdminFarm();
  const updateFarmMutation = useUpdateAdminFarm();
  const impersonateMutation = useImpersonateUser();
  const { data: phoneUsers, isFetching: phoneSearching } = useAdminUsersByPhone(phoneLookup);

  const farms = farmsResp?.data ?? [];

  const resetWizard = () => {
    setWizardStep(1);
    setFarmName('');
    setDistrict('');
    setVillage('');
    setOwnerName('');
    setOwnerPhone('');
    setLanguage('mr');
    setPlan('pro');
    setCreatedResult(null);
  };

  const handleOpenWizard = () => {
    resetWizard();
    setWizardOpen(true);
  };

  const handleCreateFarmSubmit = async () => {
    try {
      const res = await createFarmMutation.mutateAsync({
        farmName: farmName.trim(),
        ownerName: ownerName.trim(),
        ownerPhone: ownerPhone.trim(),
        district: district.trim(),
        village: village.trim(),
        language,
        plan
      });
      setCreatedResult(res);
      setWizardStep(4);
      notify.success(t('adminApp.farmCreatedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdResult) return;
    const text = `Farm: ${createdResult.farm.name}\nPhone: ${createdResult.credentials.phone}\nPIN: ${createdResult.credentials.pin}`;
    try {
      await navigator.clipboard.writeText(text);
      notify.success(t('adminApp.credentialsCopied'));
    } catch {
      notify.error('Clipboard copy unavailable');
    }
  };

  const handleImpersonate = (row: AdminFarmListItem) => {
    if (!row.owner_user_id) {
      notify.error('No owner user found for this farm');
      return;
    }
    setImpersonateReason('');
    setImpersonateTarget({ userId: row.owner_user_id, label: row.name });
  };

  const handleConfirmImpersonate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impersonateTarget || impersonateReason.trim().length < 5) return;
    try {
      const session = await impersonateMutation.mutateAsync({
        userId: impersonateTarget.userId,
        reason: impersonateReason.trim()
      });
      setImpersonateTarget(null);
      setImpersonateReason('');
      startImpersonation(session);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), {
        replace: true
      });
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleToggleSuspend = async (row: AdminFarmListItem) => {
    if (row.is_active) {
      setSuspendTarget(row);
      return;
    }
    try {
      await updateFarmMutation.mutateAsync({ id: row.id, action: 'reactivate' });
      notify.success(t('adminApp.reactivatedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleConfirmSuspend = async () => {
    if (!suspendTarget) return;
    try {
      await updateFarmMutation.mutateAsync({
        id: suspendTarget.id,
        action: 'suspend',
        reason: 'Suspended by superadmin'
      });
      notify.success(t('adminApp.suspendedMsg'));
      setSuspendTarget(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const columns = useMemo<TableColumn<AdminFarmListItem>[]>(
    () => [
      {
        key: 'name',
        header: t('adminApp.cols.farmName'),
        render: (row) => (
          <div>
            <button
              type="button"
              onClick={() => navigate(`/admin/farms/${row.id}`)}
              className="font-semibold text-brand-700 hover:underline text-left"
            >
              {row.name}
            </button>
            {row.village ? <div className="text-xs text-ink-500">{row.village}</div> : null}
          </div>
        )
      },
      {
        key: 'owner',
        header: t('adminApp.cols.owner'),
        render: (row) => (
          <div>
            <div className="font-medium text-ink-900">{row.owner_name ?? '—'}</div>
            <div className="text-xs text-ink-500 tabular-nums">{row.owner_phone ?? ''}</div>
          </div>
        )
      },
      {
        key: 'district',
        header: t('adminApp.cols.district'),
        render: (row) => row.district || '—'
      },
      {
        key: 'plan',
        header: t('adminApp.cols.plan'),
        render: (row) => <Badge tone="neutral">{row.plan}</Badge>
      },
      {
        key: 'users',
        header: t('adminApp.cols.users'),
        align: 'right',
        render: (row) => <span className="tabular-nums font-medium">{row.users_count}</span>
      },
      {
        key: 'cycles',
        header: t('adminApp.cols.cycles'),
        align: 'right',
        render: (row) => <span className="tabular-nums font-medium">{formatNumber(row.cycles_count)}</span>
      },
      {
        key: 'last_active',
        header: t('adminApp.cols.lastActive'),
        render: (row) =>
          row.last_active_at
            ? formatDate(row.last_active_at)
            : '—'
      },
      {
        key: 'status',
        header: t('adminApp.cols.status'),
        render: (row) => (
          <Badge tone={row.is_active ? 'success' : 'danger'}>
            {row.is_active ? t('adminApp.statusActive') : t('adminApp.statusSuspended')}
          </Badge>
        )
      },
      {
        key: 'actions',
        header: t('adminApp.cols.actions'),
        align: 'right',
        render: (row) => (
          <div className="flex items-center justify-end gap-1 flex-wrap min-w-[160px]">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(`/admin/farms/${row.id}`)}
              leftIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[34px] px-2 text-xs"
            >
              {t('adminApp.openBtn')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!row.owner_user_id || !row.is_active}
              onClick={() => void handleImpersonate(row)}
              leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[34px] px-2 text-xs"
            >
              {t('adminApp.impersonateBtn')}
            </Button>
            <Button
              variant={row.is_active ? 'danger' : 'primary'}
              size="sm"
              onClick={() => void handleToggleSuspend(row)}
              className="min-h-[34px] px-2 text-xs"
            >
              {row.is_active ? t('adminApp.suspendBtn') : t('adminApp.reactivateBtn')}
            </Button>
          </div>
        )
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, navigate]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-display-md tracking-[-0.015em] text-ink-900">
            {t('adminApp.farmsTitle')}
          </h1>
          <p className="text-sm text-ink-500 mt-0.5">{t('adminApp.farmsSubtitle')}</p>
        </div>

        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
          onClick={handleOpenWizard}
        >
          {t('adminApp.createFarmBtn')}
        </Button>
      </div>

      {/* User Lookup by Phone */}
      <SectionCard
        title={t('resetCredentials.phoneLookupTitle')}
        subtitle={t('resetCredentials.phoneLookupHint')}
      >
        <div className="space-y-3">
          <div className="max-w-sm">
            <Input
              label={t('auth.phoneLabel')}
              value={phoneLookup}
              onChange={(e) => setPhoneLookup(e.target.value)}
              placeholder={t('resetCredentials.phoneLookupPlaceholder')}
              prefix={<Search className="w-4 h-4" aria-hidden="true" />}
              inputMode="tel"
            />
          </div>

          {phoneLookup.trim().length >= 3 ? (
            phoneSearching && !phoneUsers ? (
              <Card className="h-16 animate-pulse bg-sand-100" />
            ) : !phoneUsers || phoneUsers.length === 0 ? (
              <p className="text-sm text-ink-500">{t('resetCredentials.phoneLookupEmpty')}</p>
            ) : (
              <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-surface">
                {phoneUsers.map((u) => (
                  <div
                    key={u.id}
                    className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-ink-900">{u.name}</span>
                        <span className="text-xs text-ink-600 tabular-nums">{u.phone}</span>
                        <Badge tone="info">{enumLabel(t, 'role', u.role)}</Badge>
                        {!u.is_active ? (
                          <Badge tone="danger">{t('enums.accountState.inactive')}</Badge>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-3 flex-wrap text-xs text-ink-500">
                        {u.farm ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/admin/farms/${u.farm!.id}`)}
                            className="text-brand-700 hover:underline font-medium"
                          >
                            {u.farm.name}
                            {u.farm.district ? ` (${u.farm.district})` : ''}
                          </button>
                        ) : (
                          <span>Platform</span>
                        )}
                        <LastResetMeta lastReset={u.last_reset} />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {u.role !== 'superadmin' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setResetState({
                              target: { id: u.id, name: u.name, phone: u.phone, role: u.role },
                              mode: 'pin'
                            })
                          }
                          leftIcon={<KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
                          className="min-h-[36px] px-2.5 text-xs"
                        >
                          {t('resetCredentials.resetPinBtn')}
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setResetState({
                            target: { id: u.id, name: u.name, phone: u.phone, role: u.role },
                            mode: 'password'
                          })
                        }
                        leftIcon={<Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                        className="min-h-[36px] px-2.5 text-xs"
                      >
                        {t('resetCredentials.resetPasswordBtn')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}
        </div>
      </SectionCard>

      {/* Filters Bar */}
      <Card variant="sand" className="p-3.5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <div className="md:col-span-2">
          <Input
            label={t('adminApp.searchLabel')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('adminApp.searchPlaceholder')}
          />
        </div>
        <Input
          label={t('adminApp.cols.district')}
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          placeholder="Nashik, Pune..."
        />
        <Select
          label={t('adminApp.cols.status')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
          options={[
            { value: 'all', label: t('adminApp.statusAll') },
            { value: 'active', label: t('adminApp.statusActive') },
            { value: 'suspended', label: t('adminApp.statusSuspended') }
          ]}
        />
      </Card>

      {isLoading ? (
        <Card className="h-64 animate-pulse bg-sand-100" />
      ) : isError ? (
        <Card className="p-6 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : farms.length === 0 ? (
        <EmptyState
          icon={<Search className="w-6 h-6" aria-hidden="true" />}
          title={t('adminApp.emptyFarmsTitle')}
          hint={t('adminApp.emptyFarmsHint')}
        />
      ) : (
        <Table columns={columns} rows={farms} rowKey={(r) => r.id} />
      )}

      {/* Create Farm Wizard Modal */}
      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title={t('adminApp.createFarmWizardTitle')}
        size="md"
        footer={
          wizardStep === 4 ? (
            <Button variant="primary" onClick={() => setWizardOpen(false)}>
              {t('ui.confirm')}
            </Button>
          ) : (
            <div className="flex items-center justify-between w-full">
              <div className="text-xs text-ink-500">
                {t('adminApp.wizardStepOf', { step: wizardStep, total: 3 })}
              </div>
              <div className="flex items-center gap-2">
                {wizardStep > 1 ? (
                  <Button
                    variant="ghost"
                    onClick={() => setWizardStep((s) => (s - 1) as 1 | 2 | 3)}
                  >
                    {t('adminApp.backBtn')}
                  </Button>
                ) : (
                  <Button variant="ghost" onClick={() => setWizardOpen(false)}>
                    {t('ui.cancel')}
                  </Button>
                )}

                {wizardStep < 3 ? (
                  <Button
                    variant="primary"
                    disabled={
                      (wizardStep === 1 && !farmName.trim()) ||
                      (wizardStep === 2 && (!ownerName.trim() || ownerPhone.trim().length < 4))
                    }
                    onClick={() => setWizardStep((s) => (s + 1) as 2 | 3)}
                  >
                    {t('adminApp.nextBtn')}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    loading={createFarmMutation.isPending}
                    onClick={() => void handleCreateFarmSubmit()}
                  >
                    {t('adminApp.createFarmBtn')}
                  </Button>
                )}
              </div>
            </div>
          )
        }
      >
        {wizardStep === 1 ? (
          <div className="space-y-3">
            <Input
              label={t('adminApp.cols.farmName')}
              value={farmName}
              onChange={(e) => setFarmName(e.target.value)}
              placeholder="Deshmukh Farms"
            />
            <Input
              label={t('adminApp.cols.district')}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder="Nashik"
            />
            <Input
              label={t('workersPage.village')}
              value={village}
              onChange={(e) => setVillage(e.target.value)}
              placeholder="Niphad"
            />
          </div>
        ) : null}

        {wizardStep === 2 ? (
          <div className="space-y-3">
            <Input
              label={t('adminApp.ownerNameLabel')}
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="Ramesh Deshmukh"
            />
            <Input
              label={t('adminApp.ownerPhoneLabel')}
              value={ownerPhone}
              onChange={(e) => setOwnerPhone(e.target.value)}
              placeholder="9876543210"
              type="tel"
            />
          </div>
        ) : null}

        {wizardStep === 3 ? (
          <div className="space-y-3">
            <Select
              label={t('workerApp.languageLabel')}
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'mr' | 'hi' | 'en')}
              options={[
                { value: 'mr', label: 'Marathi (मराठी)' },
                { value: 'en', label: 'English' },
                { value: 'hi', label: 'Hindi (हिन्दी)' }
              ]}
            />
            <Select
              label={t('adminApp.cols.plan')}
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              options={[
                { value: 'free', label: 'Free' },
                { value: 'starter', label: 'Starter' },
                { value: 'pro', label: 'Pro' },
                { value: 'enterprise', label: 'Enterprise' }
              ]}
            />
          </div>
        ) : null}

        {wizardStep === 4 && createdResult ? (
          <div className="space-y-4">
            <div className="rounded bg-amber-50 border border-amber-600/30 p-3 flex items-start gap-2.5 text-sm text-amber-600">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t('adminApp.pinOnceWarning')}</span>
            </div>

            <Card className="p-4 bg-brand-50/70 border-brand-100 space-y-3">
              <div className="flex items-center gap-2 text-brand-800 font-semibold">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <span>{createdResult.farm.name}</span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-ink-500">{t('auth.phoneLabel')}</div>
                  <div className="text-lg font-bold text-ink-900 tabular-nums">
                    {createdResult.credentials.phone}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-ink-500">{t('adminApp.generatedPinLabel')}</div>
                  <div className="text-lg font-bold text-brand-800 tabular-nums tracking-widest">
                    {createdResult.credentials.pin}
                  </div>
                </div>
              </div>

              <div className="text-xs text-ink-500">
                {t('adminApp.categoriesCopiedNote', {
                  count: createdResult.categories_created
                })}
              </div>

              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleCopyCredentials()}
              >
                {t('adminApp.copyCredentialsBtn')}
              </Button>
            </Card>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        onConfirm={() => void handleConfirmSuspend()}
        title={t('adminApp.suspendConfirmTitle')}
        consequence={t('adminApp.suspendConfirmConsequence', {
          name: suspendTarget?.name ?? ''
        })}
        confirmLabel={t('adminApp.suspendBtn')}
        destructive
        requireTypedText={suspendTarget?.name}
        loading={updateFarmMutation.isPending}
      />

      <ResetCredentialsModal
        open={Boolean(resetState)}
        onClose={() => setResetState(null)}
        target={resetState?.target ?? null}
        mode={resetState?.mode ?? 'pin'}
        endpointMode="admin"
      />

      <Modal
        open={Boolean(impersonateTarget)}
        onClose={() => setImpersonateTarget(null)}
        title={t('adminApp.impersonateModalTitle')}
        size="sm"
      >
        <form onSubmit={(e) => void handleConfirmImpersonate(e)} className="space-y-4">
          <p className="text-sm text-ink-600">{t('adminApp.impersonateReasonHint')}</p>
          <Textarea
            label={t('adminApp.impersonateReasonLabel')}
            value={impersonateReason}
            onChange={(e) => setImpersonateReason(e.target.value)}
            placeholder={t('adminApp.impersonateReasonPlaceholder')}
            rows={3}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setImpersonateTarget(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={impersonateMutation.isPending}
              disabled={impersonateReason.trim().length < 5}
            >
              {t('adminApp.impersonateStartBtn')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
