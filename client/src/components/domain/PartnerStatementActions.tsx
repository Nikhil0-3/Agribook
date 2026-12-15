import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Fingerprint, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useConfirmPartnershipSettlement,
  useDisputePartnershipSettlement,
  useVerifyLedgerIntegrity,
  type LedgerIntegrityReport,
  type PartnerStatementData
} from '../../api/expensesAndLedger';
import { formatDate } from '../../lib/format';
import { listServerWebAuthnCredentials } from '../../lib/webauthn';
import { extractNormalizedError, useAuthStore } from '../../stores/authStore';
import { Badge, Button, Modal, Textarea, notify } from '../ui';

export interface PartnerStatementActionsProps {
  statement: PartnerStatementData;
}

export function PartnerStatementActions({ statement }: PartnerStatementActionsProps) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const { partnership } = statement;

  const confirmMutation = useConfirmPartnershipSettlement(partnership.id, partnership.cycle_id);
  const disputeMutation = useDisputePartnershipSettlement(partnership.id, partnership.cycle_id);
  const verifyIntegrityMutation = useVerifyLedgerIntegrity();

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [integrityResult, setIntegrityResult] = useState<LedgerIntegrityReport | null>(
    statement.integrity ?? null
  );

  const isPartnerUser = user?.id === partnership.partner_user_id;
  const isOwnerUser = user?.role === 'owner' || user?.role === 'superadmin';
  const settlementStatus = partnership.settlement_status || '';
  const hasSettlement = Boolean(
    settlementStatus || partnership.settled_at || partnership.settled_paise > 0
  );

  const { data: partnerCreds, isLoading: loadingCreds } = useQuery({
    queryKey: ['webauthn', 'credentials', user?.id],
    enabled: Boolean(accessToken && isPartnerUser && settlementStatus === 'pending'),
    queryFn: () => listServerWebAuthnCredentials(accessToken!)
  });
  const hasRegisteredCred = (partnerCreds?.length ?? 0) > 0;

  const deadlineDate = partnership.settlement_dispute_deadline_at
    ? new Date(partnership.settlement_dispute_deadline_at)
    : null;
  const canDisputeWindow = Boolean(
    deadlineDate ? Date.now() <= deadlineDate.getTime() : hasSettlement
  );

  const displayIntegrity = integrityResult ?? statement.integrity ?? null;

  const formatAttestationMethod = (method?: string) => {
    if (!method) return '—';
    const key =
      method === 'webauthn' || method === 'session' || method === 'otp'
        ? `statement.method_${method}`
        : null;
    return key ? t(key) : method;
  };

  const handleConfirm = async () => {
    try {
      await confirmMutation.mutateAsync();
      notify.success(t('statement.confirmedToast'));
    } catch (err) {
      const isCancelled =
        err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError');
      if (!isCancelled) {
        notify.error(extractNormalizedError(err).message);
      }
    }
  };

  const handleDisputeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disputeReason.trim().length < 3) return;
    try {
      await disputeMutation.mutateAsync({
        reason: disputeReason.trim(),
        method: 'in_app'
      });
      setDisputeReason('');
      setDisputeOpen(false);
      notify.success(t('statement.disputedToast'));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    }
  };

  const handleVerifyIntegrity = async () => {
    try {
      const result = await verifyIntegrityMutation.mutateAsync(partnership.id);
      setIntegrityResult(result);
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    }
  };

  return (
    <div className="space-y-4 print:hidden">
      {hasSettlement ? (
        <div className="rounded-[12px] border border-sand-200 bg-surface p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {settlementStatus === 'attested' ? (
                <Badge tone="success">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('statement.attestedBothParties')}
                  </span>
                </Badge>
              ) : settlementStatus === 'disputed' ? (
                <Badge tone="danger">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('statement.disputedSettlement')}
                  </span>
                </Badge>
              ) : (
                <Badge tone="warning">{t('statement.proposedAwaitingConfirmation')}</Badge>
              )}
            </div>

            {deadlineDate && settlementStatus === 'pending' ? (
              <span className="text-xs text-ink-500">
                {t('statement.disputeWindowUntil', {
                  date: formatDate(deadlineDate)
                })}
              </span>
            ) : null}
          </div>

          {(partnership.owner_attested_method || partnership.partner_attested_method) ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600">
              {partnership.owner_attested_method ? (
                <span>
                  {t('statement.ownerAttestedMethodLabel', {
                    method: formatAttestationMethod(partnership.owner_attested_method)
                  })}
                </span>
              ) : null}
              {partnership.partner_attested_method ? (
                <span>
                  {t('statement.partnerAttestedMethodLabel', {
                    method: formatAttestationMethod(partnership.partner_attested_method)
                  })}
                </span>
              ) : null}
            </div>
          ) : null}

          {partnership.settlement_dispute_reason ? (
            <p className="text-xs text-red-700 font-medium">
              {partnership.settlement_dispute_reason}
            </p>
          ) : null}

          {isPartnerUser && settlementStatus === 'pending' && !loadingCreds && !hasRegisteredCred ? (
            <div className="rounded-[10px] border border-amber-600/30 bg-amber-50 p-3 text-xs text-ink-800 space-y-2">
              <div className="flex items-start gap-2 font-semibold text-amber-800">
                <Fingerprint className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('statement.requiresBiometricTitle')}</span>
              </div>
              <p className="text-ink-700">{t('statement.requiresBiometricHint')}</p>
              <Link
                to="/partner/profile"
                className="inline-flex items-center gap-1.5 font-semibold text-brand-800 hover:underline"
              >
                <Fingerprint className="w-3.5 h-3.5" aria-hidden="true" />
                {t('statement.registerFingerprintLink')}
              </Link>
            </div>
          ) : null}

          {isPartnerUser && settlementStatus === 'pending' ? (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={confirmMutation.isPending}
                disabled={loadingCreds || !hasRegisteredCred}
                leftIcon={<Fingerprint className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleConfirm()}
              >
                {t('statement.confirmWithBiometricBtn')}
              </Button>
              {canDisputeWindow ? (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => setDisputeOpen(true)}
                >
                  {t('statement.disputeSettlementBtn')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-[12px] border border-sand-200 bg-sand-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {displayIntegrity ? (
            <>
              <div
                className={`text-xs font-semibold flex items-center gap-1.5 ${
                  displayIntegrity.ok ? 'text-brand-800' : 'text-red-700'
                }`}
                data-testid="statement-integrity-status"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {displayIntegrity.ok
                    ? t('statement.integrityIntactText', {
                        count: displayIntegrity.verified_count
                      })
                    : t('statement.integrityBrokenText', {
                        index: (displayIntegrity.broken_entry?.index ?? 0) + 1
                      })}
                </span>
              </div>
              <div className="text-[11px] text-ink-500 font-mono truncate">
                {t('statement.integrityHeadLabel')}:{' '}
                <Link
                  to={`/verify/${displayIntegrity.head_hash}`}
                  className="text-brand-800 hover:underline"
                >
                  {displayIntegrity.head_hash}
                </Link>
              </div>
            </>
          ) : null}
        </div>

        {isOwnerUser ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={verifyIntegrityMutation.isPending}
            leftIcon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void handleVerifyIntegrity()}
            className="shrink-0"
          >
            {t('statement.verifyIntegrityBtn')}
          </Button>
        ) : null}
      </div>

      <Modal
        open={disputeOpen}
        onClose={() => setDisputeOpen(false)}
        title={t('statement.disputeModalTitle')}
        size="sm"
      >
        <form onSubmit={(e) => void handleDisputeSubmit(e)} className="space-y-4">
          <p className="text-sm text-ink-600">{t('statement.disputeModalHint')}</p>
          <Textarea
            label={t('statement.disputeReasonLabel')}
            value={disputeReason}
            onChange={(e) => setDisputeReason(e.target.value)}
            placeholder={t('statement.disputeReasonPlaceholder')}
            rows={3}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDisputeOpen(false)}>
              {t('ui.cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={disputeMutation.isPending}
              disabled={disputeReason.trim().length < 3}
            >
              {t('statement.submitDisputeBtn')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
