import React from 'react';
import { CloudRain, CloudSun, MapPin, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  formatWeatherNumber,
  useWeatherCurrent,
  useWeatherForecast
} from '../../api/weather';
import { formatNumber } from '../../lib/format';
import { Card } from '../ui';

export interface WeatherDashboardCardProps {
  compact?: boolean;
}

export function WeatherDashboardCard({ compact = false }: WeatherDashboardCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: currentData, isLoading: currentLoading } = useWeatherCurrent();
  const { data: forecastData, isLoading: forecastLoading } = useWeatherForecast();

  if (currentLoading && forecastLoading && !forecastData && !currentData) {
    return (
      <Card
        className={
          compact ? 'h-12 animate-pulse bg-sand-100' : 'h-28 animate-pulse bg-sand-100'
        }
      />
    );
  }

  const placeLabel =
    currentData?.place?.label ?? forecastData?.place?.label ?? t('weatherPage.title');
  const showCurrent = Boolean(currentData?.weather_api_enabled && currentData?.current);
  const todayForecast = forecastData?.forecast?.[0];
  const rainChance =
    currentData?.current?.rain_chance_pct ?? todayForecast?.rain_chance_pct ?? null;

  const advisories = forecastData?.advisories ?? [];
  const topAdvisory =
    advisories.find((a) => a.severity === 'critical') ??
    advisories.find((a) => a.severity === 'warning') ??
    advisories[0] ??
    null;

  const dotClass =
    topAdvisory?.severity === 'critical'
      ? 'bg-red-600'
      : topAdvisory?.severity === 'warning'
        ? 'bg-amber-600'
        : 'bg-brand-600';

  if (compact) {
    const tempSummary = showCurrent
      ? formatWeatherNumber(currentData?.current?.temp, '°C')
      : todayForecast?.max_temp != null && todayForecast?.min_temp != null
        ? `${formatWeatherNumber(todayForecast.max_temp, '°')} / ${formatWeatherNumber(todayForecast.min_temp, '°C')}`
        : null;
    const conditionText = showCurrent
      ? currentData?.current?.condition
      : todayForecast?.condition ?? null;

    return (
      <button
        type="button"
        onClick={() => navigate('/weather')}
        data-testid="compact-weather-line"
        className="w-full text-left rounded-[14px] border border-sand-200 bg-surface px-3.5 py-2.5 min-h-[48px] shadow-soft hover:border-brand-600/50 hover:bg-brand-50/20 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap text-xs sm:text-sm text-ink-700">
          <span className="w-7 h-7 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <span className="font-semibold text-ink-900 truncate max-w-[150px] sm:max-w-xs">
            {placeLabel}
          </span>
          {tempSummary ? (
            <span className="font-bold text-ink-900 tabular-nums shrink-0">{tempSummary}</span>
          ) : null}
          {conditionText ? <span className="text-ink-600 shrink-0">{conditionText}</span> : null}
          {rainChance !== null ? (
            <span className="inline-flex items-center gap-1 rounded-chip bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-600 tabular-nums shrink-0">
              <CloudRain className="w-3.5 h-3.5" aria-hidden="true" />
              {t('weatherPage.rainChanceShort', { pct: formatNumber(rainChance) })}
            </span>
          ) : null}
        </div>
        <ChevronRight className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => navigate('/weather')}
      className="w-full text-left rounded-card border border-sand-200 bg-surface p-4 hover:border-brand-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 mb-6"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-700">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{placeLabel}</span>
          </div>

          <div className="flex items-baseline gap-3 flex-wrap">
            {showCurrent ? (
              <span className="text-2xl font-bold text-ink-900 tabular-nums">
                {formatWeatherNumber(currentData?.current?.temp, '°C')}
              </span>
            ) : (
              <span className="text-lg font-bold text-ink-900 tabular-nums">
                {formatWeatherNumber(todayForecast?.max_temp, '°')} /{' '}
                {formatWeatherNumber(todayForecast?.min_temp, '°C')}
              </span>
            )}
            <span className="text-sm text-ink-700">
              {showCurrent
                ? currentData?.current?.condition
                : todayForecast?.condition ?? t('weatherPage.forecastOnlyLabel')}
            </span>
            {rainChance !== null ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 tabular-nums">
                <CloudRain className="w-3.5 h-3.5" aria-hidden="true" />
                {t('weatherPage.rainChanceShort', { pct: formatNumber(rainChance) })}
              </span>
            ) : null}
          </div>

          {topAdvisory ? (
            <div className="flex items-center gap-2 text-xs text-ink-700 pt-1">
              <span className={`w-2 h-2 rounded-chip shrink-0 ${dotClass}`} aria-hidden="true" />
              <span className="truncate">{topAdvisory.statement}</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1 text-ink-500 shrink-0">
          <CloudSun className="w-6 h-6 text-brand-700" aria-hidden="true" />
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </div>
      </div>
    </button>
  );
}
