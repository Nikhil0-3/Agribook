import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudRain,
  Droplets,
  Info,
  MapPin,
  Plus,
  Search,
  Star,
  Sun,
  Wind
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCycles } from '../api/plotsAndCycles';
import {
  formatWeatherNumber,
  useCreatePlace,
  usePlaceSearch,
  usePlaces,
  useSetDefaultPlace,
  useWeatherAdvisories,
  useWeatherCurrent,
  useWeatherForecast
} from '../api/weather';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  SectionCard,
  Select,
  notify
} from '../components/ui';
import { useSeasonFilter } from '../lib/season';

const SELECTED_PLACE_STORAGE_KEY = 'krishios_selected_place_id';

function weatherIcon(condition: string, rainMm: number | null) {
  if ((rainMm ?? 0) >= 2 || /rain|drizzle|thunder/i.test(condition)) {
    return <CloudRain className="w-7 h-7 text-blue-600 mx-auto" aria-hidden="true" />;
  }
  if (/cloud/i.test(condition)) {
    return <Cloud className="w-7 h-7 text-ink-500 mx-auto" aria-hidden="true" />;
  }
  return <Sun className="w-7 h-7 text-amber-600 mx-auto" aria-hidden="true" />;
}

export default function Weather() {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { season } = useSeasonFilter();

  const initialPlaceId =
    searchParams.get('place_id') ||
    (typeof window !== 'undefined' ? window.localStorage.getItem(SELECTED_PLACE_STORAGE_KEY) : '') ||
    '';

  const [selectedPlaceId, setSelectedPlaceId] = useState(initialPlaceId);
  const [selectedCycleId, setSelectedCycleId] = useState('');

  // Add place modal
  const [addOpen, setAddOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');

  const { data: places, isLoading: placesLoading } = usePlaces();
  const { data: cycles } = useCycles(season);

  // Sync selectedPlaceId once saved places load
  useEffect(() => {
    if (!places || places.length === 0) return;
    if (selectedPlaceId && places.some((p) => p.id === selectedPlaceId)) return;
    const def = places.find((p) => p.is_default) ?? places[0];
    if (def) {
      setSelectedPlaceId(def.id);
    }
  }, [places, selectedPlaceId]);

  const handleSelectPlace = (id: string) => {
    setSelectedPlaceId(id);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SELECTED_PLACE_STORAGE_KEY, id);
    }
    setSearchParams(id ? { place_id: id } : {}, { replace: true });
  };

  const activePlace = useMemo(
    () => places?.find((p) => p.id === selectedPlaceId) ?? places?.find((p) => p.is_default) ?? null,
    [places, selectedPlaceId]
  );

  const { data: currentData } = useWeatherCurrent(activePlace?.id, Boolean(activePlace));
  const { data: forecastData, isLoading: forecastLoading } = useWeatherForecast(
    activePlace?.id,
    7,
    Boolean(activePlace)
  );
  const { data: advisoriesData } = useWeatherAdvisories(
    activePlace?.id,
    selectedCycleId || undefined,
    Boolean(activePlace)
  );
  const { data: searchResults } = usePlaceSearch(searchQuery);

  const createPlaceMutation = useCreatePlace();
  const setDefaultMutation = useSetDefaultPlace();

  const handleSetDefault = async () => {
    if (!activePlace) return;
    try {
      await setDefaultMutation.mutateAsync(activePlace.id);
      notify.success(t('weatherPage.defaultUpdatedMsg', { name: activePlace.label }));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleAddSearchedPlace = async (item: {
    name: string;
    state?: string;
    lat: number;
    lng: number;
  }) => {
    try {
      const created = await createPlaceMutation.mutateAsync({
        label: item.name,
        lat: item.lat,
        lng: item.lng
      });
      handleSelectPlace(created.id);
      setAddOpen(false);
      notify.success(t('weatherPage.placeAddedMsg', { name: created.label }));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleAddManualPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    const latNum = Number(manualLat);
    const lngNum = Number(manualLng);
    if (!manualLabel.trim() || !Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      notify.error(t('weatherPage.invalidCoordsMsg'));
      return;
    }
    try {
      const created = await createPlaceMutation.mutateAsync({
        label: manualLabel.trim(),
        lat: latNum,
        lng: lngNum
      });
      handleSelectPlace(created.id);
      setAddOpen(false);
      setManualLabel('');
      setManualLat('');
      setManualLng('');
      notify.success(t('weatherPage.placeAddedMsg', { name: created.label }));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const showCurrentCard = Boolean(currentData?.weather_api_enabled && currentData?.current);
  const forecastDays = forecastData?.forecast ?? [];
  const advisories = advisoriesData?.advisories ?? forecastData?.advisories ?? [];
  const asOfIso = currentData?.as_of ?? forecastData?.as_of ?? null;
  const isStale = Boolean(currentData?.stale || forecastData?.stale);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('weatherPage.title')}
        subtitle={t('weatherPage.subtitle')}
        action={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setAddOpen(true)}
          >
            {t('weatherPage.addPlaceBtn')}
          </Button>
        }
      />

      {/* Top Place Switcher */}
      <Card className="p-4 flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <Select
            label={t('weatherPage.placeLabel')}
            value={activePlace?.id ?? ''}
            onChange={(e) => handleSelectPlace(e.target.value)}
            options={(places ?? []).map((p) => ({
              value: p.id,
              label: p.is_default ? `${p.label} (${t('weatherPage.defaultBadge')})` : p.label
            }))}
          />

          <Select
            label={t('weatherPage.linkCycleLabel')}
            value={selectedCycleId}
            onChange={(e) => setSelectedCycleId(e.target.value)}
            options={[
              { value: '', label: t('weatherPage.noCycleSelected') },
              ...(cycles ?? []).map((c) => ({
                value: c.id,
                label: c.plot_name ? `${c.crop_name} (${c.plot_name})` : c.crop_name
              }))
            ]}
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {activePlace && !activePlace.is_default ? (
            <Button
              variant="secondary"
              size="sm"
              loading={setDefaultMutation.isPending}
              leftIcon={<Star className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleSetDefault()}
            >
              {t('weatherPage.setDefaultBtn')}
            </Button>
          ) : activePlace?.is_default ? (
            <Badge tone="success">
              <CheckCircle2 className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
              {t('weatherPage.defaultBadge')}
            </Badge>
          ) : null}

          {asOfIso ? (
            <Badge tone={isStale ? 'warning' : 'neutral'}>
              <Clock className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
              {t('weatherPage.asOfTime', {
                time: new Date(asOfIso).toLocaleString(
                  i18n.language === 'mr' ? 'mr-IN' : 'en-IN',
                  { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
                )
              })}
            </Badge>
          ) : null}
        </div>
      </Card>

      {placesLoading || forecastLoading ? (
        <div className="space-y-4">
          <Card className="h-36 animate-pulse bg-sand-100" />
          <Card className="h-44 animate-pulse bg-sand-100" />
        </div>
      ) : (
        <>
          {/* Current Conditions Card (HIDDEN completely when WEATHER_API_KEY missing) */}
          {showCurrentCard && currentData?.current ? (
            <Card className="p-5 bg-brand-50/60 border-brand-100">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-card bg-surface border border-sand-200 flex items-center justify-center">
                    {weatherIcon(currentData.current.condition, null)}
                  </div>
                  <div>
                    <div className="text-caption text-ink-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      {activePlace?.label}
                    </div>
                    <div className="text-display-lg font-bold text-ink-900 tabular-nums">
                      {formatWeatherNumber(currentData.current.temp, '°C')}
                    </div>
                    <div className="text-sm text-ink-700 capitalize">
                      {currentData.current.description}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <div className="text-caption text-ink-500 flex items-center gap-1">
                      <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('weatherPage.humidityLabel')}
                    </div>
                    <div className="font-semibold tabular-nums">
                      {formatWeatherNumber(currentData.current.humidity, '%')}
                    </div>
                  </div>
                  <div>
                    <div className="text-caption text-ink-500 flex items-center gap-1">
                      <Wind className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('weatherPage.windLabel')}
                    </div>
                    <div className="font-semibold tabular-nums">
                      {formatWeatherNumber(currentData.current.wind_kmh, ' km/h')}
                    </div>
                  </div>
                  <div>
                    <div className="text-caption text-ink-500 flex items-center gap-1">
                      <CloudRain className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('weatherPage.rainChanceLabel')}
                    </div>
                    <div className="font-semibold tabular-nums">
                      {formatWeatherNumber(currentData.current.rain_chance_pct, '%')}
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          ) : null}

          {/* 7-Day Forecast Strip */}
          <SectionCard title={t('weatherPage.sevenDayTitle')}>
            {forecastDays.length === 0 ? (
              <EmptyState
                icon={<Cloud className="w-6 h-6" aria-hidden="true" />}
                title={t('weatherPage.emptyForecastTitle')}
                hint={t('weatherPage.emptyForecastHint')}
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {forecastDays.map((day) => (
                  <Card key={day.date} className="p-3 text-center space-y-2">
                    <div className="text-xs font-semibold text-ink-700">
                      {new Date(`${day.date}T00:00:00`).toLocaleDateString(
                        i18n.language === 'mr' ? 'mr-IN' : 'en-IN',
                        { weekday: 'short', day: 'numeric', month: 'short' }
                      )}
                    </div>
                    {weatherIcon(day.condition, day.rain_mm)}
                    <div className="flex items-center justify-center gap-1.5 text-sm tabular-nums">
                      <span className="font-bold text-ink-900">
                        {formatWeatherNumber(day.max_temp, '°')}
                      </span>
                      <span className="text-ink-500">
                        / {formatWeatherNumber(day.min_temp, '°')}
                      </span>
                    </div>
                    <div className="text-xs text-blue-600 font-medium tabular-nums">
                      {formatWeatherNumber(day.rain_mm, ' mm')}
                    </div>
                    <div className="text-xs text-ink-500 tabular-nums">
                      {t('weatherPage.humidityShort')}: {formatWeatherNumber(day.humidity, '%')}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </SectionCard>

          {/* Farm Advisories */}
          <SectionCard title={t('weatherPage.advisoriesTitle')}>
            {advisories.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-6 h-6 text-brand-700" aria-hidden="true" />}
                title={t('weatherPage.noAdvisoriesTitle')}
                hint={t('weatherPage.noAdvisoriesHint')}
              />
            ) : (
              <div className="space-y-3">
                {advisories.map((adv, idx) => {
                  const isCritical = adv.severity === 'critical';
                  const isWarning = adv.severity === 'warning';
                  const borderClass = isCritical
                    ? 'border-red-600/30 bg-red-50/70'
                    : isWarning
                      ? 'border-amber-600/30 bg-amber-50/70'
                      : 'border-blue-600/30 bg-blue-50/70';
                  const iconColor = isCritical
                    ? 'text-red-600'
                    : isWarning
                      ? 'text-amber-600'
                      : 'text-blue-600';

                  return (
                    <Card key={`${adv.code}-${idx}`} className={`p-4 ${borderClass}`}>
                      <div className="flex items-start gap-3">
                        {isCritical || isWarning ? (
                          <AlertTriangle
                            className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`}
                            aria-hidden="true"
                          />
                        ) : (
                          <Info className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} aria-hidden="true" />
                        )}
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge
                              tone={isCritical ? 'danger' : isWarning ? 'warning' : 'info'}
                            >
                              {adv.severity}
                            </Badge>
                            {adv.date ? (
                              <span className="text-caption text-ink-500">{adv.date}</span>
                            ) : null}
                          </div>
                          <div className="font-semibold text-ink-900">{adv.statement}</div>
                          <div className="text-sm text-ink-700">{adv.action}</div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </>
      )}

      {/* Add Place Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('weatherPage.addPlaceBtn')}
        size="md"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <Input
              label={t('weatherPage.searchPlaceLabel')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Baramati, Niphad, Pune..."
            />

            <div className="max-h-48 overflow-y-auto border border-sand-200 rounded divide-y divide-sand-200">
              {(searchResults ?? []).map((item, idx) => (
                <button
                  key={`${item.name}-${idx}`}
                  type="button"
                  onClick={() => void handleAddSearchedPlace(item)}
                  className="w-full text-left px-3 py-2.5 hover:bg-sand-50 flex items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <div className="font-medium text-ink-900">{item.name}</div>
                    <div className="text-xs text-ink-500">
                      {[item.district, item.state].filter(Boolean).join(', ')}
                    </div>
                  </div>
                  <span className="text-xs text-ink-500 tabular-nums">
                    {item.lat.toFixed(2)}, {item.lng.toFixed(2)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => void handleAddManualPlace(e)}
            className="space-y-3 border-t border-sand-200 pt-4"
          >
            <div className="text-sm font-semibold text-ink-900 flex items-center gap-1.5">
              <Search className="w-4 h-4 text-ink-500" aria-hidden="true" />
              {t('weatherPage.manualCoordsTitle')}
            </div>
            <Input
              label={t('weatherPage.placeNameLabel')}
              value={manualLabel}
              onChange={(e) => setManualLabel(e.target.value)}
              placeholder="My Farm Plot"
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Latitude"
                type="number"
                step="any"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                placeholder="18.5204"
              />
              <Input
                label="Longitude"
                type="number"
                step="any"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
                placeholder="73.8567"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              loading={createPlaceMutation.isPending}
              className="w-full"
            >
              {t('weatherPage.saveManualPlaceBtn')}
            </Button>
          </form>
        </div>
      </Modal>
    </div>
  );
}
