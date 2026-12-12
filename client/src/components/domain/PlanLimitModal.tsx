import React from 'react';
import { ArrowUpRight, Lock, MessageCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, Modal } from '../ui';
import { formatNumber } from '../../lib/format';
import { useUiStore } from '../../stores/uiStore';

export function PlanLimitModal() {
  const { t } = useTranslation();
  const alert = useUiStore((s) => s.planLimitAlert);
  const clear = useUiStore((s) => s.clearPlanLimitAlert);

  if (!alert) return null;

  const limitLabel = t(`planUsage.limitNames.${alert.limitName}`, {
    defaultValue: alert.limitName
  });
  const currentPlanLabel = t(`planUsage.plans.${alert.plan}`, {
    defaultValue: alert.plan
  });
  const nextPlanLabel = alert.nextPlan
    ? t(`planUsage.plans.${alert.nextPlan}`, { defaultValue: alert.nextPlan })
    : '';
  const usedDisplay = formatNumber(Number(alert.used) || 0);
  const limitDisplay =
    alert.limit === 'unlimited'
      ? t('planUsage.unlimitedLabel')
      : formatNumber(Number(alert.limit) || 0);

  return (
    <Modal
      open={Boolean(alert)}
      onClose={clear}
      title={t('planUsage.limitModalTitle')}
      size="sm"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-card border border-amber-600/30 bg-amber-50 p-3.5">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 text-sm">
            <div className="font-semibold text-ink-900">
              {t('planUsage.limitHitSummary', {
                limitName: limitLabel,
                used: usedDisplay,
                limit: limitDisplay,
                plan: currentPlanLabel
              })}
            </div>
            <p className="text-ink-700">{alert.message}</p>
          </div>
        </div>

        {nextPlanLabel ? (
          <div className="rounded-card border border-brand-200 bg-brand-50/60 px-3.5 py-2.5 text-sm text-brand-900">
            {t('planUsage.upgradePathLine', {
              from: currentPlanLabel,
              to: nextPlanLabel
            })}
          </div>
        ) : null}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <a
            href={alert.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-button bg-brand-700 text-white text-sm font-semibold hover:bg-brand-800 transition-colors flex-1"
          >
            <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('planUsage.whatsappUpgradeBtn')}</span>
            <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </a>
          <Button type="button" variant="secondary" onClick={clear} className="sm:w-auto">
            {t('common.close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
