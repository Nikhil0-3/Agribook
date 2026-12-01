import React from 'react';
import { Activity, Building2, Sprout, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAdminStats } from '../api/admin';
import { Card, StatCard } from '../components/ui';

export default function AdminStats() {
  const { t } = useTranslation();
  const { data: stats, isLoading } = useAdminStats();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-ink-900">{t('adminApp.nav.stats')}</h1>
        <p className="text-xs text-ink-500">{t('adminApp.statsSubtitle')}</p>
      </div>

      {isLoading || !stats ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="h-28 animate-pulse bg-sand-100" />
          <Card className="h-28 animate-pulse bg-sand-100" />
          <Card className="h-28 animate-pulse bg-sand-100" />
          <Card className="h-28 animate-pulse bg-sand-100" />
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label={t('adminApp.statsTotalFarms')}
            value={String(stats.total_farms)}
            delta={`${stats.active_farms} active • ${stats.suspended_farms} suspended`}
            icon={<Building2 className="w-5 h-5" aria-hidden="true" />}
            tone="info"
          />
          <StatCard
            label={t('adminApp.statsActive7Days')}
            value={String(stats.active_farms_last_7_days)}
            icon={<Activity className="w-5 h-5" aria-hidden="true" />}
            tone="success"
          />
          <StatCard
            label={t('adminApp.statsTotalUsers')}
            value={String(stats.total_users)}
            icon={<Users className="w-5 h-5" aria-hidden="true" />}
            tone="neutral"
          />
          <StatCard
            label={t('adminApp.statsTotalCycles')}
            value={String(stats.total_cycles)}
            delta={`${stats.active_cycles} active`}
            icon={<Sprout className="w-5 h-5" aria-hidden="true" />}
            tone="warning"
          />
        </div>
      )}
    </div>
  );
}
