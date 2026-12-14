import React, { useEffect, useState } from 'react';
import { Save, Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useCurrentFarm,
  useUpdateReferenceYields,
  type ReferenceYieldRow
} from '../../api/farms';
import { formatNumber } from '../../lib/format';
import { pickLocalizedName } from '../../lib/localizedNames';
import { Badge, Button, SectionCard, notify } from '../ui';

export function ReferenceYieldsCard() {
  const { t, i18n } = useTranslation();
  const { data: farmData, isLoading } = useCurrentFarm(true);
  const updateYields = useUpdateReferenceYields();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const rows = farmData?.reference_yield_rows ?? [];
    if (rows.length > 0) {
      const next: Record<string, string> = {};
      for (const row of rows) {
        next[row.crop_key] = String(row.yield_kg_per_acre);
      }
      setDrafts(next);
    }
  }, [farmData]);

  const rows: ReferenceYieldRow[] = farmData?.reference_yield_rows ?? [];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = rows
      .map((row) => {
        const parsed = Number(drafts[row.crop_key] ?? row.yield_kg_per_acre);
        return {
          crop_key: row.crop_key,
          yield_kg_per_acre: Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : row.yield_kg_per_acre
        };
      })
      .filter((item) => item.yield_kg_per_acre > 0);

    try {
      await updateYields.mutateAsync(payload);
      notify.success(t('settingsPage.refYieldsSavedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <SectionCard
      title={t('settingsPage.refYieldsTitle')}
      subtitle={t('settingsPage.refYieldsSubtitle')}
      action={<Sprout className="w-5 h-5 text-brand-700" aria-hidden="true" />}
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        data-testid="reference-yields-card"
        className="space-y-4"
      >
        <p className="text-xs text-ink-600 bg-sand-100 rounded-lg px-3 py-2">
          {t('settingsPage.refYieldsDisclaimer')}
        </p>

        {isLoading && rows.length === 0 ? (
          <div className="h-32 rounded-xl bg-sand-100 animate-pulse" />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden bg-surface">
            <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-sand-50 text-xs font-semibold text-ink-600">
              <div className="col-span-5">{t('settingsPage.refYieldsColCrop')}</div>
              <div className="col-span-4">{t('settingsPage.refYieldsColValue')}</div>
              <div className="col-span-3 text-right">{t('settingsPage.refYieldsColSource')}</div>
            </div>
            {rows.map((row) => {
              const cropLabel = pickLocalizedName(row.names, i18n.language, row.crop_key);
              return (
                <div
                  key={row.crop_key}
                  className="grid grid-cols-12 gap-2 items-center px-3 py-2.5 text-sm"
                >
                  <div className="col-span-5 min-w-0">
                    <div className="font-medium text-ink-900 truncate">{cropLabel}</div>
                    <div className="text-[11px] text-ink-500">
                      {t('settingsPage.refYieldsNotAuthoritative')}
                    </div>
                  </div>
                  <div className="col-span-4">
                    <label className="sr-only" htmlFor={`ref-yield-${row.crop_key}`}>
                      {cropLabel}
                    </label>
                    <input
                      id={`ref-yield-${row.crop_key}`}
                      data-testid={`reference-yield-input-${row.crop_key}`}
                      type="number"
                      min="1"
                      step="50"
                      value={drafts[row.crop_key] ?? String(row.yield_kg_per_acre)}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [row.crop_key]: e.target.value }))
                      }
                      aria-label={`${cropLabel} (${t('settingsPage.refYieldsColValue')})`}
                      className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-ink-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div className="col-span-3 flex flex-col items-end gap-0.5">
                    <Badge tone={row.is_default ? 'neutral' : 'info'}>
                      {row.is_default
                        ? t('settingsPage.refYieldsDefaultTag')
                        : t('settingsPage.refYieldsCustomTag')}
                    </Badge>
                    <span className="text-[11px] text-ink-500 tabular-nums">
                      {formatNumber(Math.round((row.yield_kg_per_acre / 100) * 10) / 10, {
                        maximumFractionDigits: 1
                      })}{' '}
                      {t('cycleDetail.yieldUnitQtlPerAcre')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Button
          type="submit"
          variant="primary"
          loading={updateYields.isPending}
          leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
        >
          {t('settingsPage.refYieldsSaveBtn')}
        </Button>
      </form>
    </SectionCard>
  );
}
