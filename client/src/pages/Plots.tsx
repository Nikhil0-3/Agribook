import React, { useState } from 'react';
import { MapPin, Plus, Sprout, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCreatePlot, usePlots, type PlotFormInput } from '../api/plotsAndCycles';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  MoneyInput,
  NumberInput,
  Select,
  Sheet,
  Textarea,
  notify
} from '../components/ui';
import { formatINR } from '../lib/money';
import { useCapability } from '../hooks/useCapability';
import { useSeasonFilter } from '../lib/season';

function getNetDisplay(netPaise: number, t: (key: string) => string) {
  if (netPaise > 0) {
    return {
      tone: 'success' as const,
      textClass: 'text-brand-700',
      label: t('plots.netProfit')
    };
  }
  if (netPaise < 0) {
    return {
      tone: 'danger' as const,
      textClass: 'text-red-600',
      label: t('plots.netLoss')
    };
  }
  return {
    tone: 'neutral' as const,
    textClass: 'text-ink-500',
    label: t('plots.breakEven')
  };
}

const INITIAL_FORM: PlotFormInput = {
  name: '',
  survey_no: '',
  area: 0,
  area_unit: 'guntha',
  village: '',
  soil_type: '',
  ownership: 'owned',
  lease_rent_paise: 0,
  notes: ''
};

export default function Plots() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { season, withSeason } = useSeasonFilter();
  const canWrite = useCapability('cycle.write');

  const { data: plots, isLoading, isError, refetch } = usePlots(season);
  const createPlot = useCreatePlot();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [form, setForm] = useState<PlotFormInput>(INITIAL_FORM);
  const [nameError, setNameError] = useState('');

  const handleOpenCreate = () => {
    setForm(INITIAL_FORM);
    setNameError('');
    setSheetOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setNameError(t('plots.plotName'));
      return;
    }
    setNameError('');
    try {
      const created = await createPlot.mutateAsync({
        ...form,
        name: form.name.trim(),
        lease_rent_paise: form.ownership === 'leased' ? form.lease_rent_paise ?? 0 : 0
      });
      notify.success(t('plots.savedMsg'));
      setSheetOpen(false);
      navigate(withSeason(`/plots/${created.id}`));
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('plots.title')}
        subtitle={t('plots.subtitle')}
        action={
          canWrite ? (
            <Button
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={handleOpenCreate}
            >
              {t('plots.addPlot')}
            </Button>
          ) : null
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((item) => (
            <Card key={item} className="animate-pulse space-y-4">
              <div className="h-5 w-2/3 rounded bg-sand-200" />
              <div className="h-4 w-1/2 rounded bg-sand-100" />
              <div className="h-16 rounded bg-sand-100" />
            </Card>
          ))}
        </div>
      ) : isError ? (
        <Card className="text-center space-y-3 py-8">
          <p className="text-sm text-red-600 font-medium">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : !plots || plots.length === 0 ? (
        <EmptyState
          icon={<MapPin className="w-6 h-6" aria-hidden="true" />}
          title={t('plots.emptyTitle')}
          hint={t('plots.emptyHint')}
          action={
            canWrite ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={handleOpenCreate}
              >
                {t('plots.emptyAction')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {plots.map((plot) => {
            const active = plot.active_cycle;
            const netDisplay = active ? getNetDisplay(active.net_paise, t) : null;

            return (
              <Card
                key={plot.id}
                padding="md"
                interactive
                onClick={() => navigate(withSeason(`/plots/${plot.id}`))}
                className="flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-ink-900 line-clamp-2 break-words leading-snug">
                        {plot.name}
                      </h2>
                      <p className="text-caption text-ink-500 break-words mt-0.5">
                        {[plot.village, plot.survey_no ? `#${plot.survey_no}` : '']
                          .filter(Boolean)
                          .join(' • ') || t(`plots.ownership${plot.ownership.charAt(0).toUpperCase()}${plot.ownership.slice(1)}`)}
                      </p>
                    </div>
                    <Badge tone="neutral" className="shrink-0">
                      {plot.area} {plot.area_unit}
                    </Badge>
                  </div>
                </div>

                {active && netDisplay ? (
                  <div className="rounded-[12px] bg-brand-50/50 border border-brand-100 p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-caption text-brand-800 font-medium">
                        <Sprout className="w-3.5 h-3.5 text-brand-700 shrink-0" aria-hidden="true" />
                        <span>{t('plots.activeCycle')}</span>
                      </div>
                      <div className="text-sm font-semibold text-ink-900 truncate">
                        {active.crop_name}
                        {active.season_label ? (
                          <span className="text-ink-500 font-normal"> • {active.season_label}</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`text-sm font-bold tabular-nums ${netDisplay.textClass}`}>
                        {formatINR(active.net_paise)}
                      </div>
                      <Badge tone={netDisplay.tone}>{netDisplay.label}</Badge>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[12px] border border-dashed border-sand-200 bg-sand-50/50 p-3 flex items-center justify-between text-caption text-ink-500">
                    <span>{t('plots.noActiveCycle')}</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {canWrite && plots && plots.length > 0 ? (
        <div className="sm:hidden sticky bottom-20 z-10 flex justify-end pointer-events-none">
          <Button
            variant="primary"
            className="pointer-events-auto min-h-[46px]"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={handleOpenCreate}
          >
            {t('plots.addPlot')}
          </Button>
        </div>
      ) : null}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t('plots.addPlot')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSheetOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={createPlot.isPending}
              onClick={(e) => void handleSubmit(e)}
            >
              {t('plots.savePlot')}
            </Button>
          </div>
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <Input
            label={t('plots.plotName')}
            placeholder={t('plots.plotNamePlaceholder')}
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            error={nameError}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <NumberInput
              label={t('plots.areaLabel')}
              min={0}
              step="0.5"
              value={form.area}
              onChange={(e) => setForm((prev) => ({ ...prev, area: Number(e.target.value) || 0 }))}
            />
            <Select
              label={t('plots.areaUnit')}
              value={form.area_unit}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  area_unit: e.target.value as 'guntha' | 'acre' | 'hectare'
                }))
              }
              options={[
                { value: 'guntha', label: t('plots.unitGuntha') },
                { value: 'acre', label: t('plots.unitAcre') },
                { value: 'hectare', label: t('plots.unitHectare') }
              ]}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input
              label={t('plots.village')}
              value={form.village ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, village: e.target.value }))}
            />
            <Input
              label={t('plots.surveyNo')}
              value={form.survey_no ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, survey_no: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Select
              label={t('plots.ownership')}
              value={form.ownership}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  ownership: e.target.value as 'owned' | 'leased' | 'sharecrop'
                }))
              }
              options={[
                { value: 'owned', label: t('plots.ownershipOwned') },
                { value: 'leased', label: t('plots.ownershipLeased') },
                { value: 'sharecrop', label: t('plots.ownershipSharecrop') }
              ]}
            />
            <Input
              label={t('plots.soilType')}
              value={form.soil_type ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, soil_type: e.target.value }))}
            />
          </div>

          {form.ownership === 'leased' ? (
            <MoneyInput
              label={t('plots.leaseRent')}
              valuePaise={form.lease_rent_paise ?? 0}
              onChangePaise={(paise) =>
                setForm((prev) => ({ ...prev, lease_rent_paise: paise ?? 0 }))
              }
            />
          ) : null}

          <Textarea
            label={t('plots.notes')}
            value={form.notes ?? ''}
            onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
          />
        </form>
      </Sheet>
    </div>
  );
}
