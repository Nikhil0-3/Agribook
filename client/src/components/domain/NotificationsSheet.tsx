import React, { useMemo } from 'react';
import { Bell, CheckCheck, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  type NotificationItem
} from '../../api/notifications';
import { formatDateTime } from '../../lib/format';
import { Button, EmptyState, Modal, notify } from '../ui';

export interface NotificationsSheetProps {
  open: boolean;
  onClose: () => void;
}

export function NotificationsSheet({ open, onClose }: NotificationsSheetProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useNotifications(open);
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  const items = useMemo(() => data?.items ?? [], [data]);
  const unreadCount = data?.unread_count ?? 0;

  const grouped = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const today: NotificationItem[] = [];
    const earlier: NotificationItem[] = [];
    for (const item of items) {
      const itemDay = new Date(item.created_at).toISOString().slice(0, 10);
      if (itemDay === todayStr) {
        today.push(item);
      } else {
        earlier.push(item);
      }
    }
    return [
      { key: 'today', label: t('notificationsSheet.groupToday'), rows: today },
      { key: 'earlier', label: t('notificationsSheet.groupEarlier'), rows: earlier }
    ].filter((g) => g.rows.length > 0);
  }, [items, t]);

  const handleOpenItem = async (item: NotificationItem) => {
    if (!item.read_at) {
      try {
        await markRead.mutateAsync(item.id);
      } catch {
        // Navigate regardless of transient error
      }
    }
    onClose();
    if (item.link) {
      navigate(item.link);
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllRead.mutateAsync();
      notify.success(t('notificationsSheet.markedAllMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('notificationsSheet.title')} size="md">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-500">
            {t('notificationsSheet.unreadCountLabel', { count: unreadCount })}
          </span>
          {unreadCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              loading={markAllRead.isPending}
              leftIcon={<CheckCheck className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleMarkAll()}
            >
              {t('notificationsSheet.markAllReadBtn')}
            </Button>
          ) : null}
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-16 rounded-card bg-sand-100 animate-pulse" />
            ))}
          </div>
        ) : isError ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-sm text-red-600">{t('plots.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-6 h-6" aria-hidden="true" />}
            title={t('notificationsSheet.emptyTitle')}
            hint={t('notificationsSheet.emptyHint')}
          />
        ) : (
          <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
            {grouped.map((group) => (
              <div key={group.key} className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                  {group.label}
                </div>
                <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-surface">
                  {group.rows.map((item) => {
                    const isUnread = !item.read_at;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void handleOpenItem(item)}
                        className={`w-full text-left px-3.5 py-3 min-h-[44px] flex items-start justify-between gap-3 transition-colors hover:bg-sand-50 ${
                          isUnread ? 'bg-brand-50/40' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                              isUnread ? 'bg-brand-700' : 'bg-transparent'
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-semibold text-ink-900">{item.title}</div>
                            {item.body ? (
                              <p className="text-xs text-ink-700 line-clamp-2">{item.body}</p>
                            ) : null}
                            <div className="text-[11px] text-ink-500">
                              {formatDateTime(item.created_at, {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-ink-400 shrink-0 mt-1" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
