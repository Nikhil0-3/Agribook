import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Edit3,
  KeyRound,
  Lock,
  MessageCircle,
  Phone,
  Plus,
  SlidersHorizontal,
  Users
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useClosePartnership,
  useCreatePartnership,
  useCyclePartnerships,
  useFarmPartners,
  usePartnershipDetail,
  usePartnershipFairness,
  useSplitRuleTemplate,
  useUpdatePartnership,
  useUpdatePartnershipRules,
  type PartnershipListItem
} from '../../api/partnerships';
import { useCapability } from '../../hooks/useCapability';
import { formatDate, formatPercent } from '../../lib/format';
import { formatINR } from '../../lib/money';
import {
  Badge,
  BalanceChip,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DateField,
  EmptyState,
  Input,
  Modal,
  NumberInput,
  RadioGroup,
  SectionCard,
  Select,
  Sheet,
  notify
} from '../ui';
import { FairnessPanel } from './FairnessPanel';
import { ResetCredentialsModal, type ResetTargetUser } from './ResetCredentialsModal';
import { RuleEditorTable, type EditableRuleRow } from './RuleEditorTable';

export interface CyclePartnerTabProps {
  cycleId: string;
  isSettled: boolean;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function extractErrMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return fallback;
}

interface PartnerCardProps {
  partnership: PartnershipListItem;
  cycleId: string;
  isSettled: boolean;
  canWrite: boolean;
  canSettle: boolean;
  canManageUsers: boolean;
  onEditShare: (p: PartnershipListItem) => void;
  onEditRules: (p: PartnershipListItem) => void;
  onCloseRequest: (p: PartnershipListItem) => void;
  onResetPin: (p: PartnershipListItem) => void;
}

function PartnerCard({
  partnership,
  isSettled,
  canWrite,
  canSettle,
  canManageUsers,
  onEditShare,
  onEditRules,
  onCloseRequest,
  onResetPin
}: PartnerCardProps) {
  const { t } = useTranslation();
  const { data: detail } = usePartnershipDetail(partnership.id);
  const { data: fairness } = usePartnershipFairness(partnership.id);

  const statusTone =
    partnership.status === 'active'
      ? ('success' as const)
      : partnership.status === 'closed'
        ? ('neutral' as const)
        : ('warning' as const);

  const isEditable = partnership.status !== 'closed' && !isSettled;

  return (
    <Card className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg font-semibold text-ink-900">{partnership.partner_name}</h3>
            <Badge tone={statusTone}>
              {t(
                `partnership.status${partnership.status.charAt(0).toUpperCase()}${partnership.status.slice(1)}`
              )}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-500">
            {partnership.partner_phone ? (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                {partnership.partner_phone}
              </span>
            ) : null}
            <span>
              {t('partnership.revenueShare')}:{' '}
              <strong className="text-ink-900 tabular-nums">
                {formatPercent(partnership.revenue_share_pct, 0)}
              </strong>
            </span>
            <span>
              {t('partnership.startDate')}:{' '}
              {formatDate(partnership.start_date)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <BalanceChip amountPaise={partnership.balance_paise ?? 0} />
        </div>
      </div>

      {partnership.settlement_status === 'pending' ? (() => {
        const pendingEntry = partnership.settlements?.find(
          (s) => s.settlement_status === 'pending'
        );
        if (!pendingEntry) return null;
        return (
          <div className="rounded-[10px] border border-amber-600/30 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            {t('statement.proposedSettlementNotice', {
              amount: formatINR(pendingEntry.amount_paise),
              date: formatDate(
                partnership.settlement_proposed_at ?? pendingEntry.settled_at
              )
            })}
          </div>
        );
      })() : null}

      {detail ? (
        <FairnessPanel
          revenueSharePct={partnership.revenue_share_pct}
          rules={detail.rules}
          actualRevenuePaise={fairness?.total_revenue_paise}
          actualCategories={fairness?.category_actuals}
        />
      ) : null}

      {((isEditable && (canWrite || canSettle)) || canManageUsers) ? (
        <div className="flex flex-wrap gap-2 pt-2 border-t border-sand-200">
          {isEditable && canWrite ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Edit3 className="w-4 h-4" aria-hidden="true" />}
                onClick={() => onEditShare(partnership)}
              >
                {t('partnership.editShare')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<SlidersHorizontal className="w-4 h-4" aria-hidden="true" />}
                onClick={() => onEditRules(partnership)}
              >
                {t('partnership.editRules')}
              </Button>
            </>
          ) : null}
          {canManageUsers && partnership.partner_user_id ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onResetPin(partnership)}
            >
              {t('resetCredentials.resetPinBtn')}
            </Button>
          ) : null}
          {isEditable && canSettle ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Lock className="w-4 h-4 text-red-600" aria-hidden="true" />}
              onClick={() => onCloseRequest(partnership)}
            >
              {t('partnership.closePartnership')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

export function CyclePartnerTab({ cycleId, isSettled }: CyclePartnerTabProps) {
  const { t } = useTranslation();
  const canWrite = useCapability('partnership.write');
  const canSettle = useCapability('partnership.settle');
  const canListUsers = useCapability('user.manage');

  const { data: partnerships, isLoading } = useCyclePartnerships(cycleId);
  const { data: template } = useSplitRuleTemplate();
  const { data: farmPartners } = useFarmPartners(canListUsers);

  const createPartnership = useCreatePartnership(cycleId);

  // Add Partner state
  const [addOpen, setAddOpen] = useState(false);
  const [partnerMode, setPartnerMode] = useState<'existing' | 'new'>('new');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [inviteModal, setInviteModal] = useState<{
    code: string;
    expires_at: string;
    partner_name: string;
    partner_phone: string;
  } | null>(null);
  const [revenueSharePct, setRevenueSharePct] = useState<number>(50);
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [draftRules, setDraftRules] = useState<EditableRuleRow[]>([]);

  // Edit Share modal state
  const [editShareTarget, setEditShareTarget] = useState<PartnershipListItem | null>(null);
  const [editSharePct, setEditSharePct] = useState<number>(50);
  const [editApproval, setEditApproval] = useState(true);

  // Edit Rules sheet state
  const [editRulesTargetId, setEditRulesTargetId] = useState<string | undefined>(undefined);
  const [effectiveFrom, setEffectiveFrom] = useState(todayYmd);
  const [ruleReason, setRuleReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [editedRules, setEditedRules] = useState<EditableRuleRow[]>([]);
  const [confirmExpensesOpen, setConfirmExpensesOpen] = useState(false);

  // Close partnership state
  const [closeTarget, setCloseTarget] = useState<PartnershipListItem | null>(null);
  const [resetTarget, setResetTarget] = useState<ResetTargetUser | null>(null);

  const { data: activeEditDetail } = usePartnershipDetail(editRulesTargetId);
  const { data: activeEditFairness } = usePartnershipFairness(editRulesTargetId);
  const { data: editShareDetail } = usePartnershipDetail(editShareTarget?.id);
  const { data: editShareFairness } = usePartnershipFairness(editShareTarget?.id);

  const updateShareMutation = useUpdatePartnership(editShareTarget?.id ?? '', cycleId);
  const updateRulesMutation = useUpdatePartnershipRules(editRulesTargetId ?? '', cycleId);
  const closeMutation = useClosePartnership(closeTarget?.id ?? '', cycleId);

  useEffect(() => {
    if (addOpen && template && draftRules.length === 0) {
      setDraftRules(
        template.map((item) => ({
          category_id: item.category_id,
          category_name: item.category_name,
          names: item.names,
          group: item.group,
          is_labour: item.is_labour,
          bearer: item.bearer,
          farmer_pct: item.farmer_pct,
          partner_pct: item.partner_pct
        }))
      );
    }
  }, [addOpen, template, draftRules.length]);

  useEffect(() => {
    if (activeEditDetail) {
      setEditedRules(
        activeEditDetail.rules.map((r) => ({
          category_id: r.category_id,
          category_name: r.category_name,
          names: r.names,
          group: r.group,
          is_labour: r.is_labour,
          bearer: r.bearer,
          farmer_pct: r.farmer_pct,
          partner_pct: r.partner_pct
        }))
      );
    }
  }, [activeEditDetail]);

  const handleOpenAdd = () => {
    setPartnerMode(farmPartners && farmPartners.length > 0 ? 'existing' : 'new');
    setSelectedUserId(farmPartners?.[0]?.id ?? '');
    setNewName('');
    setNewPhone('');
    const usedShare = (partnerships ?? [])
      .filter((p) => p.status !== 'closed')
      .reduce((acc, p) => acc + p.revenue_share_pct, 0);
    setRevenueSharePct(Math.max(0, Math.min(50, 100 - usedShare)));
    setApprovalRequired(true);
    setDraftRules(
      (template ?? []).map((item) => ({
        category_id: item.category_id,
        category_name: item.category_name,
        names: item.names,
        group: item.group,
        is_labour: item.is_labour,
        bearer: item.bearer,
        farmer_pct: item.farmer_pct,
        partner_pct: item.partner_pct
      }))
    );
    setAddOpen(true);
  };

  const handleCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await createPartnership.mutateAsync({
        ...(partnerMode === 'existing'
          ? { partner_user_id: selectedUserId }
          : {
              new_partner: {
                name: newName.trim(),
                phone: newPhone.trim()
              }
            }),
        revenue_share_pct: revenueSharePct,
        approval_required: approvalRequired,
        rules: draftRules.map((r) => ({
          category_id: r.category_id,
          category_name: r.category_name,
          farmer_pct: r.farmer_pct,
          partner_pct: r.partner_pct,
          bearer: r.bearer
        }))
      });
      notify.success(t('partnership.createdMsg'));
      setAddOpen(false);
      if (created.invite) {
        setInviteModal(created.invite);
      }
    } catch (err) {
      notify.error(extractErrMessage(err, t('plots.loadError')));
    }
  };

  const handleSaveShare = async () => {
    if (!editShareTarget) return;
    try {
      await updateShareMutation.mutateAsync({
        revenue_share_pct: editSharePct,
        approval_required: editApproval
      });
      notify.success(t('partnership.updatedShareMsg'));
      setEditShareTarget(null);
    } catch (err) {
      notify.error(extractErrMessage(err, t('plots.loadError')));
    }
  };

  const submitRulesUpdate = async () => {
    if (!editRulesTargetId) return;
    try {
      await updateRulesMutation.mutateAsync({
        effective_from: effectiveFrom,
        reason: ruleReason.trim(),
        rules: editedRules.map((r) => ({
          category_id: r.category_id,
          category_name: r.category_name,
          farmer_pct: r.farmer_pct,
          partner_pct: r.partner_pct,
          bearer: r.bearer
        }))
      });
      notify.success(t('partnership.rulesSavedMsg'));
      setConfirmExpensesOpen(false);
      setEditRulesTargetId(undefined);
    } catch (err) {
      setConfirmExpensesOpen(false);
      notify.error(extractErrMessage(err, t('plots.loadError')));
    }
  };

  const handleRulesSaveClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleReason.trim()) {
      setReasonError(t('partnership.reasonRequired'));
      return;
    }
    setReasonError('');

    if (activeEditDetail && activeEditDetail.cycle_expense_count > 0) {
      setConfirmExpensesOpen(true);
      return;
    }

    void submitRulesUpdate();
  };

  const handleClosePartnership = async () => {
    if (!closeTarget) return;
    try {
      await closeMutation.mutateAsync();
      notify.success(t('partnership.closedMsg'));
      setCloseTarget(null);
    } catch (err) {
      notify.error(extractErrMessage(err, t('plots.loadError')));
    }
  };

  const totalActiveShare = (partnerships ?? [])
    .filter((p) => p.status !== 'closed')
    .reduce((acc, p) => acc + p.revenue_share_pct, 0);

  if (isLoading) {
    return <Card className="h-44 animate-pulse bg-sand-100" />;
  }

  return (
    <div className="space-y-4">
      {!partnerships || partnerships.length === 0 ? (
        <SectionCard title={t('cycleDetail.tabs.partner')}>
          <EmptyState
            icon={<Users className="w-6 h-6" aria-hidden="true" />}
            title={t('partnership.emptyTitle')}
            hint={t('partnership.emptyHint')}
            action={
              canWrite && !isSettled ? (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={handleOpenAdd}
                >
                  {t('partnership.addPartner')}
                </Button>
              ) : undefined
            }
          />
        </SectionCard>
      ) : (
        <>
          {canWrite && !isSettled && totalActiveShare < 100 ? (
            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={handleOpenAdd}
              >
                {t('partnership.addPartner')}
              </Button>
            </div>
          ) : null}

          <div className="space-y-4">
            {partnerships.map((p) => (
              <PartnerCard
                key={p.id}
                partnership={p}
                cycleId={cycleId}
                isSettled={isSettled}
                canWrite={canWrite}
                canSettle={canSettle}
                canManageUsers={canListUsers}
                onEditShare={(item) => {
                  setEditShareTarget(item);
                  setEditSharePct(item.revenue_share_pct);
                  setEditApproval(item.approval_required);
                }}
                onEditRules={(item) => {
                  setRuleReason('');
                  setReasonError('');
                  setEffectiveFrom(todayYmd());
                  setEditRulesTargetId(item.id);
                }}
                onCloseRequest={(item) => setCloseTarget(item)}
                onResetPin={(item) =>
                  setResetTarget({
                    id: item.partner_user_id,
                    name: item.partner_name,
                    phone: item.partner_phone,
                    role: 'partner'
                  })
                }
              />
            ))}
          </div>
        </>
      )}

      {/* Add Partner Flow Sheet */}
      <Sheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('partnership.addPartner')}
        className="max-w-3xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={createPartnership.isPending}
              onClick={(e) => void handleCreatePartner(e)}
            >
              {t('partnership.savePartner')}
            </Button>
          </div>
        }
      >
        <form onSubmit={(e) => void handleCreatePartner(e)} className="space-y-5">
          {farmPartners && farmPartners.length > 0 ? (
            <RadioGroup
              name="partner-source"
              value={partnerMode}
              onChange={(val) => setPartnerMode(val as 'existing' | 'new')}
              options={[
                { value: 'existing', label: t('partnership.partnerModeExisting') },
                { value: 'new', label: t('partnership.partnerModeNew') }
              ]}
            />
          ) : null}

          {partnerMode === 'existing' && farmPartners && farmPartners.length > 0 ? (
            <Select
              label={t('partnership.selectExistingPartner')}
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              options={farmPartners.map((u) => ({
                value: u.id,
                label: `${u.name} (${u.phone})`
              }))}
            />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('partnership.partnerName')}
                  placeholder={t('partnership.partnerNamePlaceholder')}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  required
                />
                <Input
                  label={t('partnership.partnerPhone')}
                  placeholder={t('partnership.partnerPhonePlaceholder')}
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  required
                />
              </div>
              <div className="rounded-lg border border-brand-100 bg-brand-50/70 p-3 text-xs text-brand-900">
                {t('partnership.inviteCodeHint')}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <NumberInput
              label={t('partnership.revenueShare')}
              min={0}
              max={100}
              step="1"
              suffix="%"
              value={revenueSharePct}
              onChange={(e) =>
                setRevenueSharePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
              }
            />
            <Checkbox
              checked={approvalRequired}
              onChange={setApprovalRequired}
              label={t('partnership.approvalRequired')}
            />
          </div>

          <FairnessPanel revenueSharePct={revenueSharePct} rules={draftRules} />

          <div className="space-y-2">
            <div>
              <h3 className="text-sm font-semibold text-ink-900">
                {t('partnership.reviewRulesTitle')}
              </h3>
              <p className="text-caption text-ink-500">{t('partnership.reviewRulesHint')}</p>
            </div>
            <RuleEditorTable rows={draftRules} onChange={setDraftRules} />
          </div>
        </form>
      </Sheet>

      {/* Edit Share Modal */}
      <Modal
        open={Boolean(editShareTarget)}
        onClose={() => setEditShareTarget(null)}
        title={t('partnership.editShare')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditShareTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={updateShareMutation.isPending}
              onClick={() => void handleSaveShare()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <NumberInput
            label={t('partnership.revenueShare')}
            min={0}
            max={100}
            step="1"
            suffix="%"
            value={editSharePct}
            onChange={(e) =>
              setEditSharePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
            }
          />
          <Checkbox
            checked={editApproval}
            onChange={setEditApproval}
            label={t('partnership.approvalRequired')}
          />
          {editShareDetail ? (
            <FairnessPanel
              revenueSharePct={editSharePct}
              rules={editShareDetail.rules}
              actualRevenuePaise={editShareFairness?.total_revenue_paise}
              actualCategories={editShareFairness?.category_actuals}
            />
          ) : null}
        </div>
      </Modal>

      {/* Edit Rules Sheet */}
      <Sheet
        open={Boolean(editRulesTargetId)}
        onClose={() => setEditRulesTargetId(undefined)}
        title={t('partnership.editRules')}
        className="max-w-3xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditRulesTargetId(undefined)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={updateRulesMutation.isPending}
              onClick={(e) => handleRulesSaveClick(e)}
            >
              {t('partnership.saveRules')}
            </Button>
          </div>
        }
      >
        <form onSubmit={handleRulesSaveClick} className="space-y-4">
          <div className="rounded-lg border border-amber-600/30 bg-amber-50 p-3 flex items-start gap-2 text-sm text-amber-600">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('partnership.historyWarning')}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <DateField
              label={t('partnership.effectiveFrom')}
              value={effectiveFrom}
              onChange={setEffectiveFrom}
            />
            <Input
              label={t('partnership.reasonLabel')}
              placeholder={t('partnership.reasonPlaceholder')}
              value={ruleReason}
              onChange={(e) => {
                setRuleReason(e.target.value);
                setReasonError('');
              }}
              error={reasonError}
              required
            />
          </div>

          {activeEditDetail ? (
            <FairnessPanel
              revenueSharePct={activeEditDetail.revenue_share_pct}
              rules={editedRules}
              actualRevenuePaise={activeEditFairness?.total_revenue_paise}
              actualCategories={activeEditFairness?.category_actuals}
            />
          ) : null}

          <RuleEditorTable rows={editedRules} onChange={setEditedRules} />
        </form>
      </Sheet>

      <ConfirmDialog
        open={confirmExpensesOpen}
        onClose={() => setConfirmExpensesOpen(false)}
        onConfirm={() => void submitRulesUpdate()}
        title={t('partnership.rulesConfirmTitle')}
        consequence={t('partnership.rulesConfirmBody', {
          count: activeEditDetail?.cycle_expense_count ?? 0,
          date: effectiveFrom
        })}
        confirmLabel={t('partnership.rulesConfirmAction', { date: effectiveFrom })}
        loading={updateRulesMutation.isPending}
      />

      <ConfirmDialog
        open={Boolean(closeTarget)}
        onClose={() => setCloseTarget(null)}
        onConfirm={() => void handleClosePartnership()}
        title={t('partnership.closeConfirmTitle')}
        consequence={t('partnership.closeConfirmBody')}
        confirmLabel={t('partnership.closePartnership')}
        destructive
        requireTypedText={t('partnership.closeConfirmWord')}
        loading={closeMutation.isPending}
      />
      <ResetCredentialsModal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        target={resetTarget}
        mode="pin"
        endpointMode="auth"
      />

      <Modal
        open={Boolean(inviteModal)}
        onClose={() => setInviteModal(null)}
        title={t('partnership.inviteCreatedTitle')}
        size="sm"
        footer={
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setInviteModal(null)}>
              {t('ui.close')}
            </Button>
          </div>
        }
      >
        {inviteModal ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-600">
              {t('partnership.inviteCreatedHint', {
                name: inviteModal.partner_name,
                phone: inviteModal.partner_phone
              })}
            </p>
            <div className="rounded-card border border-brand-200 bg-brand-50/60 p-4 text-center space-y-1">
              <div className="text-caption uppercase tracking-wide text-ink-500">
                {t('partnership.inviteCodeField')}
              </div>
              <div
                className="text-3xl font-bold tracking-[0.28em] text-brand-800 tabular-nums"
                data-testid="partner-invite-code"
              >
                {inviteModal.code}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                onClick={() => {
                  const text = t('partnership.inviteWhatsappShare', {
                    name: inviteModal.partner_name,
                    url: `${window.location.origin}/login`,
                    phone: inviteModal.partner_phone,
                    code: inviteModal.code
                  });
                  void navigator.clipboard.writeText(text).then(() => {
                    notify.success(t('resetCredentials.copiedMsg'));
                  });
                }}
              >
                {t('resetCredentials.copyBtn')}
              </Button>
              <a
                href={`https://wa.me/91${inviteModal.partner_phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                  t('partnership.inviteWhatsappShare', {
                    name: inviteModal.partner_name,
                    url: `${window.location.origin}/login`,
                    phone: inviteModal.partner_phone,
                    code: inviteModal.code
                  })
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[10px] border border-brand-600/30 bg-brand-50 text-brand-800 text-xs font-semibold hover:bg-brand-100"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                {t('resetCredentials.whatsappShareBtn')}
              </a>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
