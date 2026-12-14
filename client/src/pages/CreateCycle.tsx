import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Search, Sprout } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useCreateCycle,
  useCropMaster,
  usePlots,
  type CropMasterItem
} from '../api/plotsAndCycles';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  DateField,
  EmptyState,
  Input,
  NumberInput,
  RadioGroup,
  Select,
  Stepper,
  Textarea,
  VoiceMicButton,
  notify
} from '../components/ui';
import { cn } from '../lib/cn';
import { pickLocalizedName } from '../lib/localizedNames';
import { useSeasonFilter } from '../lib/season';

function addDaysYmd(ymd: string, days: number): string {
  const parsed = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function CreateCycle() {
  const { id: routePlotId } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { season, withSeason } = useSeasonFilter();

  const { data: crops, isLoading: cropsLoading } = useCropMaster();
  const { data: plots } = usePlots('all');
  const createCycle = useCreateCycle();

  const [step, setStep] = useState(0);
  const [cropSearch, setCropSearch] = useState('');
  const [selectedCrop, setSelectedCrop] = useState<CropMasterItem | null>(null);

  const [plotId, setPlotId] = useState(routePlotId ?? '');
  const [mode, setMode] = useState<'batch' | 'orchard'>('batch');
  const [seasonLabel, setSeasonLabel] = useState(season !== 'all' ? season : 'kharif2026');
  const [variety, setVariety] = useState('');
  const [plantingDate, setPlantingDate] = useState(todayYmd);
  const [expectedHarvestDate, setExpectedHarvestDate] = useState('');
  const [area, setArea] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [hasPartnership, setHasPartnership] = useState<'no' | 'yes'>('no');
  const [harvestError, setHarvestError] = useState('');

  useEffect(() => {
    if (routePlotId) {
      setPlotId(routePlotId);
    } else if (!plotId && plots && plots.length > 0) {
      setPlotId(plots[0].id);
    }
  }, [routePlotId, plots, plotId]);

  useEffect(() => {
    if (!plotId || !plots) return;
    const matchedPlot = plots.find((p) => p.id === plotId);
    if (matchedPlot && area === 0) {
      setArea(matchedPlot.area);
    }
  }, [plotId, plots, area]);

  const filteredCrops = useMemo(() => {
    if (!crops) return [];
    const q = cropSearch.trim().toLowerCase();
    if (!q) return crops;
    return crops.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.names?.en ?? '').toLowerCase().includes(q) ||
        (c.names?.mr ?? '').toLowerCase().includes(q) ||
        (c.names?.hi ?? '').toLowerCase().includes(q)
    );
  }, [crops, cropSearch]);

  const handleSelectCrop = (crop: CropMasterItem) => {
    setSelectedCrop(crop);
    setMode(crop.default_mode);
    if (crop.default_mode === 'batch') {
      setExpectedHarvestDate(addDaysYmd(plantingDate, crop.typical_days || 90));
    } else {
      setExpectedHarvestDate('');
    }
    setHarvestError('');
  };

  const handleNextFromStep2 = () => {
    if (mode === 'batch' && !expectedHarvestDate) {
      setHarvestError(t('createCycle.expectedHarvestRequired'));
      return;
    }
    setHarvestError('');
    setStep(2);
  };

  const handleCreate = async () => {
    if (!selectedCrop || !plotId) return;
    if (mode === 'batch' && !expectedHarvestDate) {
      setHarvestError(t('createCycle.expectedHarvestRequired'));
      setStep(1);
      return;
    }

    try {
      const created = await createCycle.mutateAsync({
        plot_id: plotId,
        crop_id: selectedCrop.id,
        crop_name: selectedCrop.name,
        variety: variety.trim(),
        mode,
        season_label: seasonLabel.trim(),
        planting_date: plantingDate,
        expected_harvest_date: expectedHarvestDate || null,
        area: Number(area) || 0,
        has_partnership: hasPartnership === 'yes',
        notes: notes.trim()
      });
      notify.success(t('createCycle.createdMsg'));
      navigate(withSeason(`/cycles/${created.id}`));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const selectedPlotObj = plots?.find((p) => p.id === plotId);

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title={t('createCycle.title')}
        subtitle={t('createCycle.subtitle')}
        breadcrumbs={[
          { label: t('plots.title'), to: withSeason('/plots') },
          ...(selectedPlotObj
            ? [{ label: selectedPlotObj.name, to: withSeason(`/plots/${selectedPlotObj.id}`) }]
            : []),
          { label: t('createCycle.title') }
        ]}
        action={
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ArrowLeft className="w-4 h-4" aria-hidden="true" />}
            onClick={() => navigate(-1)}
          >
            {t('createCycle.back')}
          </Button>
        }
      />

      <Stepper
        steps={[
          { id: 'crop', label: t('createCycle.step1Title') },
          { id: 'details', label: t('createCycle.step2Title') },
          { id: 'partnership', label: t('createCycle.step3Title') }
        ]}
        currentStep={step}
        onStepClick={(idx) => {
          if (idx < step) setStep(idx);
        }}
      />

      {step === 0 ? (
        <Card className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-ink-900">{t('createCycle.step1Title')}</h2>
            <p className="text-caption text-ink-500">{t('createCycle.selectCropHint')}</p>
          </div>

          <Input
            placeholder={t('createCycle.searchCropPlaceholder')}
            value={cropSearch}
            onChange={(e) => setCropSearch(e.target.value)}
            prefix={<Search className="w-4 h-4" aria-hidden="true" />}
          />

          {cropsLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((idx) => (
                <div key={idx} className="h-24 rounded-card bg-sand-100 animate-pulse" />
              ))}
            </div>
          ) : filteredCrops.length === 0 ? (
            <EmptyState
              icon={<Sprout className="w-6 h-6" aria-hidden="true" />}
              title={t('createCycle.noCropsFound')}
              hint={t('createCycle.selectCropHint')}
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredCrops.map((crop) => {
                const isSelected = selectedCrop?.id === crop.id;
                return (
                  <button
                    key={crop.id}
                    type="button"
                    onClick={() => handleSelectCrop(crop)}
                    className={cn(
                      'min-h-[88px] rounded-card border p-3.5 text-left transition-colors flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                      isSelected
                        ? 'border-brand-700 bg-brand-50'
                        : 'border-sand-200 bg-surface hover:bg-sand-50'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-base font-semibold text-ink-900">
                          {pickLocalizedName(crop.names, i18n.language, crop.name)}
                        </div>
                        {pickLocalizedName(crop.names, i18n.language, crop.name) !== crop.name ? (
                          <div className="text-caption text-ink-500">{crop.name}</div>
                        ) : null}
                      </div>
                      {isSelected ? (
                        <span className="w-5 h-5 rounded-full bg-brand-700 text-surface flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      ) : null}
                    </div>
                    <Badge tone={crop.default_mode === 'orchard' ? 'info' : 'neutral'}>
                      {crop.default_mode === 'orchard'
                        ? t('cycles.modeOrchard')
                        : t('cycles.modeBatch')}
                    </Badge>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button
              variant="primary"
              disabled={!selectedCrop}
              onClick={() => setStep(1)}
            >
              {t('createCycle.next')}
            </Button>
          </div>
        </Card>
      ) : null}

      {step === 1 ? (
        <Card className="space-y-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-lg font-semibold text-ink-900">{t('createCycle.step2Title')}</h2>
              {selectedCrop ? (
                <p className="text-caption text-ink-500">
                  {t('createCycle.selectedCrop')}: {pickLocalizedName(selectedCrop.names, i18n.language, selectedCrop.name)}
                </p>
              ) : null}
            </div>
          </div>

          <Select
            label={t('createCycle.plotLabel')}
            value={plotId}
            onChange={(e) => {
              const nextPlotId = e.target.value;
              setPlotId(nextPlotId);
              const nextPlot = plots?.find((p) => p.id === nextPlotId);
              if (nextPlot) setArea(nextPlot.area);
            }}
            placeholder={t('createCycle.selectPlotPlaceholder')}
            options={(plots ?? []).map((p) => ({
              value: p.id,
              label: `${p.name} (${p.area} ${p.area_unit})`
            }))}
          />

          <RadioGroup
            label={t('createCycle.modeLabel')}
            name="cycle-mode"
            value={mode}
            onChange={(val) => {
              const nextMode = val as 'batch' | 'orchard';
              setMode(nextMode);
              setHarvestError('');
              if (nextMode === 'batch' && !expectedHarvestDate && selectedCrop) {
                setExpectedHarvestDate(addDaysYmd(plantingDate, selectedCrop.typical_days || 90));
              }
            }}
            options={[
              {
                value: 'batch',
                label: t('cycles.modeBatch'),
                hint: t('createCycle.modeBatchDesc')
              },
              {
                value: 'orchard',
                label: t('cycles.modeOrchard'),
                hint: t('createCycle.modeOrchardDesc')
              }
            ]}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <DateField
              label={t('createCycle.plantingDate')}
              value={plantingDate}
              onChange={setPlantingDate}
            />
            <DateField
              label={
                mode === 'batch'
                  ? t('createCycle.expectedHarvestDate')
                  : t('createCycle.expectedHarvestOptional')
              }
              value={expectedHarvestDate}
              onChange={(val) => {
                setExpectedHarvestDate(val);
                setHarvestError('');
              }}
              error={harvestError}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <NumberInput
              label={t('createCycle.areaLabel')}
              min={0}
              step="0.5"
              value={area}
              suffix={selectedPlotObj?.area_unit ?? 'guntha'}
              onChange={(e) => setArea(Number(e.target.value) || 0)}
            />
            <Input
              label={t('createCycle.seasonLabel')}
              placeholder={t('createCycle.seasonPlaceholder')}
              value={seasonLabel}
              onChange={(e) => setSeasonLabel(e.target.value)}
            />
            <Input
              label={t('createCycle.varietyLabel')}
              placeholder={t('createCycle.varietyPlaceholder')}
              value={variety}
              onChange={(e) => setVariety(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Textarea
              label={t('createCycle.notesLabel')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <VoiceMicButton
              testId="cycle-notes-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setNotes(trimmed);
              }}
            />
          </div>

          <div className="flex justify-between pt-2">
            <Button variant="secondary" onClick={() => setStep(0)}>
              {t('createCycle.back')}
            </Button>
            <Button
              variant="primary"
              disabled={!plotId}
              onClick={handleNextFromStep2}
            >
              {t('createCycle.next')}
            </Button>
          </div>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-ink-900">{t('createCycle.partnerQuestion')}</h2>
            <p className="text-sm text-ink-500">{t('createCycle.partnerHint')}</p>
          </div>

          <RadioGroup
            name="has-partnership"
            value={hasPartnership}
            onChange={(val) => setHasPartnership(val as 'no' | 'yes')}
            options={[
              {
                value: 'no',
                label: t('createCycle.partnerNo'),
                hint: t('createCycle.partnerNoDesc')
              },
              {
                value: 'yes',
                label: t('createCycle.partnerYes'),
                hint: t('createCycle.partnerYesDesc')
              }
            ]}
          />

          <div className="rounded-lg bg-sand-50 border border-sand-200 p-4 space-y-2">
            <div className="text-caption font-semibold uppercase tracking-wide text-ink-500">
              {t('createCycle.summaryHeading')}
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="text-ink-500">{t('createCycle.selectedCrop')}</div>
              <div className="font-medium text-ink-900">
                {pickLocalizedName(selectedCrop?.names, i18n.language, selectedCrop?.name ?? '')}
              </div>
              <div className="text-ink-500">{t('createCycle.plotLabel')}</div>
              <div className="font-medium text-ink-900">{selectedPlotObj?.name}</div>
              <div className="text-ink-500">{t('createCycle.modeLabel')}</div>
              <div className="font-medium text-ink-900">
                {mode === 'orchard' ? t('cycles.modeOrchard') : t('cycles.modeBatch')}
              </div>
              <div className="text-ink-500">{t('createCycle.areaLabel')}</div>
              <div className="font-medium tabular-nums text-ink-900">
                {area} {selectedPlotObj?.area_unit ?? 'guntha'}
              </div>
            </div>
          </div>

          <div className="flex justify-between pt-2">
            <Button variant="secondary" onClick={() => setStep(1)}>
              {t('createCycle.back')}
            </Button>
            <Button
              variant="primary"
              loading={createCycle.isPending}
              onClick={() => void handleCreate()}
            >
              {t('createCycle.createButton')}
            </Button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
