import React, { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Plus, Undo2, XCircle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { pickLocalizedName } from '../lib/localizedNames';
import {
  useApproveRequest,
  useRejectRequest,
  useRequests,
  useWithdrawRequest,
  type ChangeRequestItem,
  type RequestEntityType,
  type RequestStatus
} from '../api/requests';
import { ExpenseEntrySheet } from '../components/domain/ExpenseEntrySheet';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  Select,
  Tabs,
  VoiceMicButton,
  notify,
  type TabItem
} from '../components/ui';
import { formatDateTime } from '../lib/format';
import { formatINR } from '../lib/money';
import { enumLabel } from '../lib/enums';
import { useAuthStore } from '../stores/authStore';

function statusTone(status: RequestStatus) {
  switch (status) {
    case 'approved':
      return 'success' as const;
    case 'rejected':
      return 'danger' as const;
    case 'withdrawn':
    case 'expired':
      return 'neutral' as const;
    default:
      return 'warning' as const;
  }
}

export default function Requests() {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === 'owner' || user?.role === 'superadmin';
  const isPartner = user?.role === 'partner';

  const [statusFilter, setStatusFilter] = useState<RequestStatus | 'all'>('pending');
  const [entityFilter, setEntityFilter] = useState<RequestEntityType | ''>('');
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(
    searchParams.get('new') === 'expense'
  );

  const [rejectTarget, setRejectTarget] = useState<ChangeRequestItem | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [withdrawTarget, setWithdrawTarget] = useState<ChangeRequestItem | null>(null);

  const { data: requests, isLoading, isError, refetch } = useRequests({
    status: statusFilter,
    ...(entityFilter ? { entity: entityFilter } : {})
  });

  const approveMutation = useApproveRequest();
  const rejectMutation = useRejectRequest();
  const withdrawMutation = useWithdrawRequest();

  const statusTabs = useMemo<TabItem[]>(
    () => [
      { value: 'pending', label: t('requests.statusPending') },
      { value: 'approved', label: t('requests.statusApproved') },
      { value: 'rejected', label: t('requests.statusRejected') },
      { value: 'withdrawn', label: t('requests.statusWithdrawn') },
      { value: 'expired', label: t('requests.statusExpired') },
      { value: 'all', label: t('requests.statusAll') }
    ],
    [t]
  );

  const handleApprove = async (item: ChangeRequestItem) => {
    try {
      await approveMutation.mutateAsync(item.id);
      notify.success(t('requests.approvedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    try {
      await rejectMutation.mutateAsync({ id: rejectTarget.id, note: rejectNote.trim() });
      notify.success(t('requests.rejectedMsg'));
      setRejectTarget(null);
      setRejectNote('');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleWithdrawConfirm = async () => {
    if (!withdrawTarget) return;
    try {
      await withdrawMutation.mutateAsync(withdrawTarget.id);
      notify.success(t('requests.withdrawnMsg'));
      setWithdrawTarget(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const renderPayloadSummary = (reqItem: ChangeRequestItem) => {
    const p = reqItem.payload ?? {};
    const amountPaise =
      typeof p.amount_paise === 'number' ? p.amount_paise : Number(p.amount_paise || 0);
    const desc = typeof p.description === 'string' ? p.description : '';
    const reason = typeof p.reason === 'string' ? p.reason : '';
    const catLabel = reqItem.category_name
      ? pickLocalizedName(reqItem.category_names, i18n.language, reqItem.category_name)
      : null;

    return (
      <div className="space-y-1 text-sm text-ink-700">
        {amountPaise > 0 ? (
          <div className="text-base font-bold text-ink-900 tabular-nums">
            {formatINR(amountPaise)}
          </div>
        ) : null}
        {catLabel ? <div>{catLabel}</div> : null}
        {desc ? <div className="text-ink-700">{desc}</div> : null}
        {reason ? (
          <div className="text-red-600">
            {t('requests.reasonLabel')}: {reason}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('requests.title')}
        subtitle={
          isPartner ? t('requests.partnerSubtitle') : t('requests.ownerSubtitle')
        }
        action={
          isPartner ? (
            <Button
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setExpenseSheetOpen(true)}
            >
              {t('partnerApp.submitExpenseBtn')}
            </Button>
          ) : null
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <Tabs
          items={statusTabs}
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as RequestStatus | 'all')}
          ariaLabel={t('requests.title')}
        />

        <div className="w-full sm:w-52">
          <Select
            label={t('requests.entityFilter')}
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value as RequestEntityType | '')}
            options={[
              { value: '', label: t('requests.allEntities') },
              { value: 'expense', label: t('requests.entityExpense') },
              { value: 'sale', label: t('requests.entitySale') },
              { value: 'receipt', label: t('requests.entityReceipt') },
              { value: 'attendance', label: t('requests.entityAttendance') }
            ]}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Card className="h-28 animate-pulse bg-sand-100" />
          <Card className="h-28 animate-pulse bg-sand-100" />
        </div>
      ) : isError ? (
        <Card className="py-10 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : !requests || requests.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="w-6 h-6" aria-hidden="true" />}
          title={t('requests.emptyTitle')}
          hint={t('requests.emptyHint')}
        />
      ) : (
        <div className="space-y-3">
          {requests.map((item) => {
            const cycleSettled = item.cycle_status === 'settled';
            return (
              <Card key={item.id} className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge tone="info">
                        {enumLabel(t, 'requestEntity', item.entity_type)} •{' '}
                        {enumLabel(t, 'requestAction', item.action)}
                      </Badge>
                      <Badge tone={statusTone(item.status)}>
                        {enumLabel(t, 'requestStatus', item.status)}
                      </Badge>
                      {item.crop_name ? (
                        <span className="text-sm font-semibold text-ink-900">
                          {item.crop_name}
                        </span>
                      ) : null}
                      {cycleSettled ? (
                        <Badge tone="neutral">{t('cycles.statusSettled')}</Badge>
                      ) : null}
                    </div>
                    <div className="text-caption text-ink-500">
                      {t('requests.requestedBy', {
                        name: item.requester_name ?? t('common.partnerRole'),
                        date: formatDateTime(item.requested_at)
                      })}
                    </div>
                  </div>

                  {renderPayloadSummary(item)}
                </div>

                {item.decision_note ? (
                  <div className="text-sm rounded bg-sand-50 border border-sand-200 px-3 py-2 text-ink-700">
                    <span className="font-medium">{t('requests.decisionNoteLabel')}:</span>{' '}
                    {item.decision_note}
                  </div>
                ) : null}

                {item.status === 'pending' ? (
                  <div className="pt-2 border-t border-sand-200 flex items-center justify-end gap-2 flex-wrap">
                    {isOwner ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<XCircle className="w-4 h-4 text-red-600" aria-hidden="true" />}
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectNote('');
                          }}
                        >
                          {t('requests.rejectBtn')}
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={cycleSettled}
                          loading={approveMutation.isPending}
                          leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                          onClick={() => void handleApprove(item)}
                        >
                          {t('requests.approveBtn')}
                        </Button>
                      </>
                    ) : null}

                    {isPartner && item.requested_by === user?.id ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Undo2 className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => setWithdrawTarget(item)}
                      >
                        {t('requests.withdrawBtn')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={t('requests.rejectModalTitle')}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={rejectMutation.isPending}
              onClick={() => void handleRejectConfirm()}
            >
              {t('requests.rejectBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Input
            label={t('requests.rejectNoteLabel')}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder={t('requests.rejectNotePlaceholder')}
          />
          <VoiceMicButton
            active={Boolean(rejectTarget)}
            testId="request-reason-voice-mic-btn"
            onTranscriptFinal={(transcript) => {
              const trimmed = transcript.trim();
              if (!trimmed) return;
              setRejectNote(trimmed);
            }}
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(withdrawTarget)}
        onClose={() => setWithdrawTarget(null)}
        onConfirm={() => void handleWithdrawConfirm()}
        title={t('requests.withdrawConfirmTitle')}
        consequence={t('requests.withdrawConfirmBody')}
        confirmLabel={t('requests.withdrawBtn')}
        destructive
        loading={withdrawMutation.isPending}
      />

      <ExpenseEntrySheet
        open={expenseSheetOpen}
        onClose={() => {
          setExpenseSheetOpen(false);
          if (searchParams.has('new')) {
            searchParams.delete('new');
            setSearchParams(searchParams, { replace: true });
          }
        }}
      />
    </div>
  );
}
