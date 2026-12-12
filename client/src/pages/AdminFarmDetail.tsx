import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Eye, KeyRound, Lock, Save, ShieldAlert } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useAdminFarmDetail,
  useImpersonateUser,
  useUpdateAdminFarm,
  type AdminAuditRow,
  type AdminFarmUserItem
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
  Input,
  Modal,
  Select,
  Sheet,
  StatCard,
  Table,
  Textarea,
  notify,
  type TableColumn
} from '../components/ui';
import { getFirstAccessibleRoute } from '../lib/permissions';
import { enumLabel } from '../lib/enums';
import { formatDate, formatDateTime, formatNumber } from '../lib/format';
import { useAuthStore } from '../stores/authStore';

export default function AdminFarmDetail() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const startImpersonation = useAuthStore((s) => s.startImpersonation);

  const { data: detail, isLoading, isError, refetch } = useAdminFarmDetail(id);
  const updateFarm = useUpdateAdminFarm();
  const impersonate = useImpersonateUser();

  const [suspendOpen, setSuspendOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<string>('free');
  const [planReason, setPlanReason] = useState('');
  const [selectedAudit, setSelectedAudit] = useState<AdminAuditRow | null>(null);
  const [resetState, setResetState] = useState<{
    target: ResetTargetUser;
    mode: 'pin' | 'password';
  } | null>(null);
  const [impersonateUserId, setImpersonateUserId] = useState<string | null>(null);
  const [impersonateReason, setImpersonateReason] = useState('');

  useEffect(() => {
    if (detail?.farm.plan) {
      setSelectedPlan(String(detail.farm.plan));
    }
  }, [detail?.farm.plan]);

  const handlePlanSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await updateFarm.mutateAsync({
        id: detail.farm.id,
        plan: selectedPlan,
        reason: planReason.trim() || `Plan changed to ${selectedPlan}`
      });
      setPlanReason('');
      notify.success(t('adminApp.planUpdatedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleSuspendConfirm = async () => {
    if (!detail) return;
    try {
      await updateFarm.mutateAsync({
        id: detail.farm.id,
        action: detail.farm.is_active ? 'suspend' : 'reactivate',
        reason: detail.farm.is_active ? 'Suspended from farm detail' : 'Reactivated'
      });
      notify.success(
        detail.farm.is_active ? t('adminApp.suspendedMsg') : t('adminApp.reactivatedMsg')
      );
      setSuspendOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleImpersonateUser = (userId: string) => {
    setImpersonateReason('');
    setImpersonateUserId(userId);
  };

  const handleConfirmImpersonate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impersonateUserId || impersonateReason.trim().length < 5) return;
    try {
      const session = await impersonate.mutateAsync({
        userId: impersonateUserId,
        reason: impersonateReason.trim()
      });
      setImpersonateUserId(null);
      setImpersonateReason('');
      startImpersonation(session);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), {
        replace: true
      });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const userColumns = useMemo<TableColumn<AdminFarmUserItem>[]>(
    () => [
      {
        key: 'name',
        header: t('workersPage.name'),
        render: (u) => (
          <div>
            <div className="font-semibold text-ink-900">{u.name}</div>
            <LastResetMeta lastReset={u.last_reset} />
          </div>
        )
      },
      {
        key: 'phone',
        header: t('auth.phoneLabel'),
        render: (u) => <span className="tabular-nums">{u.phone}</span>
      },
      {
        key: 'role',
        header: t('adminApp.roleLabel'),
        render: (u) => <Badge tone="info">{enumLabel(t, 'role', u.role)}</Badge>
      },
      {
        key: 'status',
        header: t('adminApp.cols.status'),
        render: (u) => (
          <Badge tone={u.is_active ? 'success' : 'neutral'}>
            {u.is_active ? t('enums.accountState.active') : t('enums.accountState.inactive')}
          </Badge>
        )
      },
      {
        key: 'actions',
        header: t('adminApp.cols.actions'),
        align: 'right',
        render: (u) => (
          <div className="flex items-center justify-end gap-1.5 flex-wrap">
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
                className="min-h-[34px] px-2.5 text-xs"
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
              className="min-h-[34px] px-2.5 text-xs"
            >
              {t('resetCredentials.resetPasswordBtn')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!u.is_active || !detail?.farm.is_active || u.role === 'superadmin'}
              onClick={() => void handleImpersonateUser(u.id)}
              leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[34px] px-2 text-xs"
            >
              {t('adminApp.impersonateBtn')}
            </Button>
          </div>
        )
      }
    ],
    [t, detail?.farm.is_active]
  );

  const auditColumns = useMemo<TableColumn<AdminAuditRow>[]>(
    () => [
      {
        key: 'created_at',
        header: t('adminApp.auditCols.time'),
        render: (r) => (
          <span className="text-xs tabular-nums">
            {formatDateTime(r.created_at)}
          </span>
        )
      },
      {
        key: 'actor',
        header: t('adminApp.auditCols.user'),
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-ink-900">{r.user_name ?? r.user_id ?? 'System'}</div>
            {r.impersonator_name ? (
              <div className="text-amber-600">via {r.impersonator_name}</div>
            ) : null}
          </div>
        )
      },
      { key: 'action', header: t('adminApp.auditCols.action'), render: (r) => r.action },
      {
        key: 'entity',
        header: t('adminApp.auditCols.entity'),
        render: (r) => (
          <div className="text-xs">
            <span className="font-medium">{r.entity}</span>
            {r.entity_id ? <div className="text-ink-500 font-mono">{r.entity_id}</div> : null}
          </div>
        )
      },
      {
        key: 'diff',
        header: '',
        align: 'right',
        render: (r) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedAudit(r)}
            className="min-h-[32px] px-2 text-xs"
          >
            {t('adminApp.viewDiffBtn')}
          </Button>
        )
      }
    ],
    [t]
  );

  if (isLoading) {
    return <Card className="h-64 animate-pulse bg-sand-100" />;
  }

  if (isError || !detail) {
    return (
      <Card className="p-6 text-center space-y-3">
        <p className="text-sm text-red-600">{t('plots.loadError')}</p>
        <Button variant="secondary" onClick={() => void refetch()}>
          {t('common.retry')}
        </Button>
      </Card>
    );
  }

  const { farm, usage, users, recent_audits } = detail;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/admin')}
            leftIcon={<ArrowLeft className="w-4 h-4" aria-hidden="true" />}
          >
            {t('adminApp.nav.farms')}
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-ink-900">{farm.name}</h1>
              <Badge tone={farm.is_active ? 'success' : 'danger'}>
                {farm.is_active ? t('adminApp.statusActive') : t('adminApp.statusSuspended')}
              </Badge>
            </div>
            <div className="text-xs text-ink-500">
              {[farm.village, farm.district].filter(Boolean).join(', ')} • {farm.slug}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Badge tone="info">
            {t('planUsage.currentPlanBadge', {
              plan: t(`planUsage.plans.${String(farm.plan ?? 'free')}`, {
                defaultValue: String(farm.plan ?? 'free')
              })
            })}
          </Badge>

          <Button
            variant={farm.is_active ? 'danger' : 'primary'}
            size="sm"
            leftIcon={<ShieldAlert className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setSuspendOpen(true)}
          >
            {farm.is_active ? t('adminApp.suspendBtn') : t('adminApp.reactivateBtn')}
          </Button>
        </div>
      </div>

      {/* Usage Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard label={t('adminApp.usagePlots')} value={formatNumber(usage.plots)} tone="neutral" />
        <StatCard label={t('adminApp.cols.cycles')} value={formatNumber(usage.cycles)} tone="success" />
        <StatCard label={t('adminApp.usageExpenses')} value={formatNumber(usage.expenses)} tone="warning" />
        <StatCard label={t('adminApp.cols.users')} value={formatNumber(usage.users)} tone="info" />
        <StatCard
          label={t('adminApp.cols.lastActive')}
          value={
            usage.last_activity
              ? formatDate(usage.last_activity)
              : '—'
          }
          tone="neutral"
        />
      </div>

      {/* Plan & Limits Editor */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink-900">{t('planUsage.adminPlanCardTitle')}</h2>
            <p className="text-xs text-ink-500">{t('planUsage.adminPlanCardSubtitle')}</p>
          </div>
          <Badge tone="neutral">
            {t(`planUsage.plans.${String(farm.plan ?? 'free')}`, {
              defaultValue: String(farm.plan ?? 'free')
            })}
          </Badge>
        </div>

        <form onSubmit={(e) => void handlePlanSave(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Select
            label={t('adminApp.cols.plan')}
            value={selectedPlan}
            onChange={(e) => setSelectedPlan(e.target.value)}
            options={[
              { value: 'free', label: 'Free' },
              { value: 'starter', label: 'Starter' },
              { value: 'pro', label: 'Pro' },
              { value: 'enterprise', label: 'Enterprise' }
            ]}
          />
          <Input
            label={t('planUsage.adminPlanReasonLabel')}
            placeholder={t('planUsage.adminPlanReasonPlaceholder')}
            value={planReason}
            onChange={(e) => setPlanReason(e.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            loading={updateFarm.isPending}
            disabled={selectedPlan === String(farm.plan ?? 'free')}
            leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
          >
            {t('planUsage.savePlanBtn')}
          </Button>
        </form>

        {detail.plan_usage ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-sand-200 text-xs">
            {detail.plan_usage.limits.map((row) => (
              <div key={row.key} className="rounded bg-sand-50 border border-sand-200 px-2.5 py-2 space-y-0.5">
                <div className="text-ink-500 truncate">
                  {t(`planUsage.limitNames.${row.key}`, { defaultValue: row.key })}
                </div>
                <div className="font-semibold text-ink-900 tabular-nums">
                  {row.key === 'exports' || row.key === 'push'
                    ? row.allowed
                      ? t('planUsage.featureIncluded')
                      : t('planUsage.featureLocked')
                    : `${formatNumber(row.used)} / ${
                        row.limit === null ? t('planUsage.unlimitedLabel') : formatNumber(row.limit)
                      }`}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Users */}
      <Card className="p-4 space-y-3">
        <h2 className="text-base font-bold text-ink-900">{t('adminApp.farmUsersTitle')}</h2>
        <Table columns={userColumns} rows={users} rowKey={(u) => u.id} />
      </Card>

      {/* Last 20 Audit Rows */}
      <Card className="p-4 space-y-3">
        <h2 className="text-base font-bold text-ink-900">{t('adminApp.recentAuditTitle')}</h2>
        <Table columns={auditColumns} rows={recent_audits} rowKey={(r) => r.id} />
      </Card>

      <ConfirmDialog
        open={suspendOpen}
        onClose={() => setSuspendOpen(false)}
        onConfirm={() => void handleSuspendConfirm()}
        title={
          farm.is_active
            ? t('adminApp.suspendConfirmTitle')
            : t('adminApp.reactivateConfirmTitle')
        }
        consequence={
          farm.is_active
            ? t('adminApp.suspendConfirmConsequence', { name: farm.name })
            : t('adminApp.reactivateConfirmConsequence', { name: farm.name })
        }
        confirmLabel={farm.is_active ? t('adminApp.suspendBtn') : t('adminApp.reactivateBtn')}
        destructive={farm.is_active}
        requireTypedText={farm.is_active ? farm.name : undefined}
        loading={updateFarm.isPending}
      />

      <Sheet
        open={Boolean(selectedAudit)}
        onClose={() => setSelectedAudit(null)}
        title={selectedAudit ? `${selectedAudit.action} • ${selectedAudit.entity}` : ''}
      >
        {selectedAudit ? (
          <div className="space-y-4 text-xs">
            <div>
              <div className="font-semibold text-ink-700 mb-1">Before</div>
              <pre className="rounded bg-sand-50 border border-sand-200 p-3 overflow-x-auto">
                {JSON.stringify(selectedAudit.before, null, 2)}
              </pre>
            </div>
            <div>
              <div className="font-semibold text-ink-700 mb-1">After</div>
              <pre className="rounded bg-sand-50 border border-sand-200 p-3 overflow-x-auto">
                {JSON.stringify(selectedAudit.after, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </Sheet>

      <ResetCredentialsModal
        open={Boolean(resetState)}
        onClose={() => setResetState(null)}
        target={resetState?.target ?? null}
        mode={resetState?.mode ?? 'pin'}
        endpointMode="admin"
      />

      <Modal
        open={Boolean(impersonateUserId)}
        onClose={() => setImpersonateUserId(null)}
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
            <Button type="button" variant="ghost" onClick={() => setImpersonateUserId(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={impersonate.isPending}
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
