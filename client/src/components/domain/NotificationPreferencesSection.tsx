import React from 'react';
import { BellRing } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
  type NotificationPreferencesShape
} from '../../api/notifications';
import { Card, SectionCard, Switch, notify } from '../ui';

export function NotificationPreferencesSection() {
  const { t } = useTranslation();
  const { data: prefs, isLoading } = useNotificationPreferences();
  const updatePrefs = useUpdateNotificationPreferences();

  const toggleChannel = async (
    key: keyof NotificationPreferencesShape['channels'],
    checked: boolean
  ) => {
    try {
      await updatePrefs.mutateAsync({ channels: { [key]: checked } });
      notify.success(t('settingsPage.savedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const toggleEvent = async (
    key: keyof NotificationPreferencesShape['events'],
    checked: boolean
  ) => {
    try {
      await updatePrefs.mutateAsync({ events: { [key]: checked } });
      notify.success(t('settingsPage.savedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <SectionCard
      title={t('settingsPage.notifPrefsTitle')}
      subtitle={t('settingsPage.notifPrefsSubtitle')}
    >
      {isLoading || !prefs ? (
        <Card className="h-32 animate-pulse bg-sand-100" />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-caption font-semibold uppercase tracking-wide text-ink-500">
              <BellRing className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
              <span>{t('settingsPage.notifChannelsHeading')}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.channels.in_app}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleChannel('in_app', v)}
                  label={t('settingsPage.notifChannelInApp')}
                />
              </div>
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.channels.push}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleChannel('push', v)}
                  label={t('settingsPage.notifChannelPush')}
                />
              </div>
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.channels.whatsapp_share}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleChannel('whatsapp_share', v)}
                  label={t('settingsPage.notifChannelWhatsapp')}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
              {t('settingsPage.notifEventsHeading')}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.events.partner_requests}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleEvent('partner_requests', v)}
                  label={t('settingsPage.notifEventPartnerRequests')}
                />
              </div>
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.events.settlements}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleEvent('settlements', v)}
                  label={t('settingsPage.notifEventSettlements')}
                />
              </div>
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.events.daily_reminder}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleEvent('daily_reminder', v)}
                  label={t('settingsPage.notifEventDailyReminder')}
                />
              </div>
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.events.overdue_receivables}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleEvent('overdue_receivables', v)}
                  label={t('settingsPage.notifEventOverdue')}
                />
              </div>
              <div className="rounded-card border border-sand-200 bg-sand-50 px-3.5 py-2.5">
                <Switch
                  checked={prefs.events.mandi_alerts}
                  disabled={updatePrefs.isPending}
                  onChange={(v) => void toggleEvent('mandi_alerts', v)}
                  label={t('settingsPage.notifEventMandi')}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
