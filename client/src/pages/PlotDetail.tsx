import React, { useState } from 'react';
import { ArrowLeft, Edit3, Plus, Sprout, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useArchivePlot,
  usePlotDetail,
  useUpdatePlot,
  type PlotFormInput
} from '../api/plotsAndCycles';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  MoneyInput,
  NumberInput,
  SectionCard,
  Select,
  Sheet,
  Textarea,
  notify
} from '../components/ui';
import { formatDate } from '../lib/format';
import { formatINR } from '../lib/money';
import { useCapability } from '../hooks/useCapability';
import { useSeasonFilter } from '../lib/season';

function getStatusBadgeTone(status: string): 'neutral' | 'success' | 'warning' | 'info' {
  if (status === 'active') return 'success';
  if (status === 'harvested') return 'warning';
  if (status === 'settled') return 'neutral';
  return 'info';
}

export default function PlotDetail() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { season, withSeason } = useSeasonFilter();
  const canWrite = useCapability('cycle.write');
  const canClose = useCapability('cycle.close');

  const { data: plot, isLoading, isError, refetch } = usePlotDetail(id, season);
  const updatePlot = useUpdatePlot(id ?? '');
  const archivePlot = useArchivePlot(id ?? '');

  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [form, setForm] = useState<PlotFormInput>({
    name: '',
    survey_no: '',
    area: 0,
    area_unit: 'guntha',
    village: '',
    soil_type: '',
    ownership: 'owned',
    lease_rent_paise: 0,
    notes: ''
  });

  const handleOpenEdit = () => {
    if (!plot) return;
    setForm({
      name: plot.name,
      survey_no: plot.survey_no,
      area: plot.area,
      area_unit: plot.area_unit,
      village: plot.village,
      soil_type: plot.soil_type,
      ownership: plot.ownership,
      lease_rent_paise: plot.lease_rent_paise,
      notes: plot.notes
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      await updatePlot.mutateAsync({
        ...form,
        name: form.name.trim(),
        lease_rent_paise: form.ownership === 'leased' ? form.lease_rent_paise ?? 0 : 0
      });
      notify.success(t('plots.updatedMsg'));
      setEditOpen(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const handleArchive = async () => {
    try {
      await archivePlot.mutateAsync('Archived from plot detail');
      notify.success(t('plots.archivedMsg'));
      navigate(withSeason('/plots'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-56 rounded bg-sand-200 animate-pulse" />
        <Card className="h-44 animate-pulse bg-sand-100" />
      </div>
    );
  }

  if (isError || !plot) {
    return (
      <Card className="text-center space-y-3 py-8">
        <p className="text-sm text-red-600 font-medium">{t('plots.loadError')}</p>
        <div className="flex justify-center gap-2">
          <Button variant="secondary" onClick={() => navigate(withSeason('/plots'))}>
            {t('plots.backToPlots')}
          </Button>
          <Button variant="primary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      </Card>
    );
  }

  const locationSummary = [
    `${plot.area} ${plot.area_unit}`,
    plot.village,
    plot.survey_no ? `#${plot.survey_no}` : '',
    plot.soil_type
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 md:hidden">
        <Link
          to={withSeason('/plots')}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-brand-700"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{t('plots.backToPlots')}</span>
        </Link>
      </div>

      <PageHeader
        title={plot.name}
        subtitle={locationSummary}
        breadcrumbs={[
          { label: t('plots.title'), to: withSeason('/plots') },
          { label: plot.name }
        ]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Edit3 className="w-4 h-4" aria-hidden="true" />}
                onClick={handleOpenEdit}
              >
                {t('plots.editPlot')}
              </Button>
            ) : null}
            {canClose && plot.is_active ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                onClick={() => setArchiveOpen(true)}
              >
                {t('plots.archivePlot')}
              </Button>
            ) : null}
            {canWrite && plot.is_active ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => navigate(withSeason(`/plots/${plot.id}/cycles/new`))}
              >
                {t('plots.addCycle')}
              </Button>
            ) : null}
          </div>
        }
      />

      <SectionCard
        title={t('plots.cyclesHistory')}
        subtitle={`${plot.cycles.length}`}
      >
        {plot.cycles.length === 0 ? (
          <EmptyState
            icon={<Sprout className="w-6 h-6" aria-hidden="true" />}
            title={t('plots.noCyclesTitle')}
            hint={t('plots.noCyclesHint')}
            action={
              canWrite && plot.is_active ? (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => navigate(withSeason(`/plots/${plot.id}/cycles/new`))}
                >
                  {t('plots.addCycle')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-sand-200">
            {plot.cycles.map((cycle) => {
              const netTone =
                cycle.net_paise > 0
                  ? 'text-brand-700'
                  : cycle.net_paise < 0
                    ? 'text-red-600'
                    : 'text-ink-700';

              return (
                <button
                  key={cycle.id}
                  type="button"
                  onClick={() => navigate(withSeason(`/cycles/${cycle.id}`))}
                  className="w-full text-left px-4 py-3.5 md:px-5 hover:bg-sand-50 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-semibold text-ink-900">
                        {cycle.crop_name}
                      </span>
                      {cycle.variety ? (
                        <span className="text-caption text-ink-500">({cycle.variety})</span>
                      ) : null}
                      <Badge tone={getStatusBadgeTone(cycle.status)}>
                        {t(
                          `cycles.status${cycle.status.charAt(0).toUpperCase()}${cycle.status.slice(1)}`
                        )}
                      </Badge>
                      <Badge tone="neutral">
                        {cycle.mode === 'orchard' ? t('cycles.modeOrchard') : t('cycles.modeBatch')}
                      </Badge>
                    </div>
                    <div className="text-caption text-ink-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      {cycle.season_label ? <span>{cycle.season_label}</span> : null}
                      <span>
                        {t('cycles.plantedOn')}:{' '}
                        {formatDate(cycle.planting_date)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                    <div className="text-right">
                      <div className="text-caption text-ink-500">{t('cycles.expenses')}</div>
                      <div className="text-sm font-medium tabular-nums text-ink-700">
                        {formatINR(cycle.total_expense_paise)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-caption text-ink-500">{t('cycles.revenue')}</div>
                      <div className="text-sm font-medium tabular-nums text-ink-700">
                        {formatINR(cycle.total_revenue_paise)}
                      </div>
                    </div>
                    <div className="text-right min-w-[96px]">
                      <div className="text-caption text-ink-500">{t('cycles.net')}</div>
                      <div className={`text-sm font-bold tabular-nums ${netTone}`}>
                        {formatINR(cycle.net_paise)}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>

      <Sheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('plots.editPlot')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={updatePlot.isPending}
              onClick={(e) => void handleSaveEdit(e)}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
          <Input
            label={t('plots.plotName')}
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput
              label={t('plots.areaLabel')}
              min={0}
              step="0.5"
              value={form.area}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, area: Number(e.target.value) || 0 }))
              }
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

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={() => void handleArchive()}
        title={t('plots.archiveConfirmTitle')}
        consequence={t('plots.archiveConfirmBody')}
        confirmLabel={t('plots.archivePlot')}
        destructive
        requireTypedText={t('plots.archiveWord')}
        loading={archivePlot.isPending}
      />
    </div>
  );
}
