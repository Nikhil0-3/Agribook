import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  MessageCircle,
  Phone,
  Sprout,
  Users
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useInvitePartnerDevice,
  usePartnersDirectory,
  type PartnerDirectoryItem
} from '../api/partnerships';
import {
  LastResetMeta,
  ResetCredentialsModal,
  type ResetTargetUser
} from '../components/domain/ResetCredentialsModal';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Modal, notify } from '../components/ui';
import { getActiveLanguage } from '../lib/format';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';
import { extractNormalizedError } from '../stores/authStore';

export default function Partners() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();

  const { data: partners, isLoading, isError, refetch } = usePartnersDirectory();
  const invitePartnerDevice = useInvitePartnerDevice();

  const [resetTarget, setResetTarget] = useState<ResetTargetUser | null>(null);
  const [inviteModalPartner, setInviteModalPartner] = useState<PartnerDirectoryItem | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const formatBalanceText = (partner: PartnerDirectoryItem) => {
    const absAmt = formatINR(Math.abs(partner.total_balance_paise));
    const isLocalLang = getActiveLanguage(i18n.language) !== 'en';
    if (partner.total_balance_paise > 0) {
      return isLocalLang
        ? t('partnersPage.farmerPaysPartnerMr', { name: partner.name, amount: absAmt })
        : partner.summary_sentence;
    }
    if (partner.total_balance_paise < 0) {
      return isLocalLang
        ? t('partnersPage.partnerPaysFarmerMr', { name: partner.name, amount: absAmt })
        : partner.summary_sentence;
    }
    return isLocalLang
      ? t('partnersPage.settledZeroMr', { name: partner.name })
      : partner.summary_sentence;
  };

  const handleOpenInvite = async (partner: PartnerDirectoryItem) => {
    setCopiedInvite(false);
    setInviteModalPartner(partner);
    try {
      await invitePartnerDevice.mutateAsync(partner.id);
      notify.success(t('partnersPage.inviteSentToast', { name: partner.name }));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    }
  };

  const inviteUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/login` : 'https://agribook.app/login';
  const inviteMessage = inviteModalPartner
    ? t('partnersPage.inviteWhatsappText', {
        name: inviteModalPartner.name,
        url: inviteUrl
      })
    : '';
  const whatsappHref = inviteModalPartner
    ? `https://wa.me/91${inviteModalPartner.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(inviteMessage)}`
    : '#';

  const handleCopyInvite = async () => {
    if (!inviteMessage) return;
    try {
      await navigator.clipboard.writeText(inviteMessage);
      setCopiedInvite(true);
      notify.success(t('resetCredentials.copiedMsg'));
    } catch {
      notify.error(t('plots.loadError'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('partnersPage.title')}
        subtitle={t('partnersPage.subtitle')}
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((idx) => (
            <Card key={idx} className="h-44 animate-pulse bg-sand-100" />
          ))}
        </div>
      ) : isError ? (
        <Card className="py-8 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : !partners || partners.length === 0 ? (
        <EmptyState
          icon={<Users className="w-7 h-7" aria-hidden="true" />}
          title={t('partnersPage.emptyTitle')}
          hint={t('partnersPage.emptyHint')}
          action={
            <Button
              variant="primary"
              leftIcon={<Sprout className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate(withSeason('/crops'))}
            >
              {t('nav.crops')}
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {partners.map((partner) => (
            <Card key={partner.id} className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-ink-900 break-words">
                    {partner.name}
                  </h2>
                  <div className="flex items-center gap-1.5 text-sm text-ink-500 mt-0.5 tabular-nums">
                    <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{partner.phone}</span>
                  </div>
                </div>
                <Badge tone={partner.registered_devices_count > 0 ? 'success' : 'neutral'}>
                  <span className="inline-flex items-center gap-1">
                    <Fingerprint className="w-3.5 h-3.5" aria-hidden="true" />
                    {partner.registered_devices_count > 0
                      ? t('partnersPage.deviceLinkedBadge', {
                          count: partner.registered_devices_count
                        })
                      : t('partnersPage.noDeviceBadge')}
                  </span>
                </Badge>
              </div>

              <div
                className={`rounded-[12px] border p-3 space-y-1 ${
                  partner.total_balance_paise < 0
                    ? 'border-clay/30 bg-clay-50'
                    : partner.total_balance_paise > 0
                      ? 'border-brand-100 bg-brand-50/50'
                      : 'border-sand-200 bg-sand-50'
                }`}
              >
                <div className="text-caption uppercase tracking-wide text-ink-500">
                  {t('ledger.netBalance')}
                </div>
                <div
                  className={`text-sm font-semibold break-words ${
                    partner.total_balance_paise < 0
                      ? 'text-clay'
                      : partner.total_balance_paise > 0
                        ? 'text-brand-800'
                        : 'text-ink-900'
                  }`}
                >
                  {formatBalanceText(partner)}
                </div>
                {(partner.advance_outstanding_paise ?? 0) > 0 ? (
                  <div className="text-xs font-medium text-amber-600 tabular-nums">
                    {t('partnersPage.advanceOutstandingLabel', {
                      amount: formatINR(partner.advance_outstanding_paise ?? 0)
                    })}
                  </div>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
                  {t('partnersPage.cyclesLabel')} ({partner.cycles.length})
                </div>
                {partner.cycles.length === 0 ? (
                  <p className="text-xs text-ink-500">{t('partnersPage.noCyclesAssigned')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {partner.cycles.map((c) => (
                      <div
                        key={c.partnership_id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-[10px] border border-sand-200 px-2.5 py-2 bg-surface"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-ink-900">{c.crop_name}</span>
                          {c.season_label ? (
                            <span className="text-ink-500"> • {c.season_label}</span>
                          ) : null}
                          <span className="text-ink-500"> • {c.revenue_share_pct}%</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(withSeason(`/partnerships/${c.partnership_id}/statement`))
                          }
                          className="text-brand-700 hover:underline font-semibold whitespace-nowrap cursor-pointer min-h-[32px] px-1"
                        >
                          {t('partnersPage.viewStatement')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <LastResetMeta lastReset={partner.last_reset} />

              <div className="pt-2 border-t border-sand-200 flex flex-col sm:flex-row flex-wrap gap-2">
                {partner.primary_partnership_id ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    leftIcon={<BookOpen className="w-4 h-4" aria-hidden="true" />}
                    onClick={() =>
                      navigate(
                        withSeason(`/partnerships/${partner.primary_partnership_id}/statement`)
                      )
                    }
                    className="w-full sm:w-auto"
                  >
                    {t('partnersPage.statementBtn')}
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                  onClick={() =>
                    setResetTarget({
                      id: partner.id,
                      name: partner.name,
                      phone: partner.phone,
                      role: 'partner'
                    })
                  }
                  className="w-full sm:w-auto"
                >
                  {t('resetCredentials.resetPinBtn')}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={
                    invitePartnerDevice.isPending && inviteModalPartner?.id === partner.id
                  }
                  leftIcon={<Fingerprint className="w-4 h-4 text-brand-700" aria-hidden="true" />}
                  onClick={() => void handleOpenInvite(partner)}
                  className="w-full sm:w-auto border border-sand-200"
                >
                  {t('partnersPage.inviteDeviceBtn')}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ResetCredentialsModal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        target={resetTarget}
        mode="pin"
        endpointMode="auth"
      />

      <Modal
        open={Boolean(inviteModalPartner)}
        onClose={() => setInviteModalPartner(null)}
        title={t('partnersPage.inviteModalTitle', { name: inviteModalPartner?.name ?? '' })}
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-ink-700 leading-relaxed">{t('partnersPage.inviteModalHint')}</p>
          <div className="rounded-[12px] border border-sand-200 bg-sand-50 p-3 text-xs text-ink-800 whitespace-pre-wrap break-words">
            {inviteMessage}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="secondary"
              leftIcon={
                copiedInvite ? (
                  <Check className="w-4 h-4 text-brand-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )
              }
              onClick={() => void handleCopyInvite()}
              className="w-full sm:flex-1"
            >
              {t('partnersPage.copyInviteBtn')}
            </Button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-[14px] bg-brand-700 hover:bg-brand-800 text-surface font-semibold text-sm px-4 py-2.5 min-h-[44px] w-full sm:flex-1 transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('resetCredentials.whatsappShareBtn')}</span>
            </a>
          </div>
        </div>
      </Modal>
    </div>
  );
}
