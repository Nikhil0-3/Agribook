import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNumber } from '../lib/format';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export type PlaceSource =
  | 'pinned'
  | 'lgd'
  | 'lgd_taluka_centre'
  | 'nominatim'
  | 'openweather'
  | 'manual';

export interface SavedPlaceItem {
  id: string;
  user_id: string;
  label: string;
  lat: number;
  lng: number;
  source?: PlaceSource | string;
  accuracy_m?: number | null;
  is_default: boolean;
  sort_order: number;
}

export interface PlaceSearchResult {
  name: string;
  names?: LocalizedNamesMap;
  district: string;
  subdistrict?: string;
  state: string;
  pincode?: string;
  country: string;
  lat: number;
  lng: number;
  source?: PlaceSource | string;
  approx?: boolean;
  accuracy_m?: number | null;
}

export function getPlaceSourceLabel(
  source: string | undefined,
  t: (key: string, opts?: Record<string, unknown>) => string
): string {
  switch ((source ?? '').toLowerCase()) {
    case 'pinned':
      return t('weatherPage.sourcePinned');
    case 'lgd':
      return t('weatherPage.sourceLgd');
    case 'lgd_taluka_centre':
      return t('weatherPage.sourceTalukaCentre');
    case 'nominatim':
      return t('weatherPage.sourceNominatim');
    case 'openweather':
      return t('weatherPage.sourceOpenweather');
    case 'manual':
      return t('weatherPage.sourceManual');
    default:
      return t('weatherPage.sourceManual');
  }
}

export interface CurrentWeatherResponse {
  place: SavedPlaceItem;
  weather_api_enabled: boolean;
  current: {
    temp: number;
    feels_like: number;
    humidity: number;
    wind_kmh: number;
    rain_chance_pct: number;
    condition: string;
    description: string;
    icon: string;
  } | null;
  latest_nasa: {
    date: string;
    t2m: number | null;
    t2m_max: number | null;
    t2m_min: number | null;
    rain_mm: number | null;
    rh2m: number | null;
    wind_kmh: number | null;
  } | null;
  as_of: string | null;
  stale: boolean;
}

export interface ForecastDailyItem {
  date: string;
  min_temp: number | null;
  max_temp: number | null;
  mean_temp: number | null;
  rain_mm: number | null;
  rain_chance_pct: number | null;
  humidity: number | null;
  wind_kmh: number | null;
  condition: string;
  icon: string;
  source: 'openweather' | 'nasa';
}

export interface WeatherAdvisoryItem {
  code: string;
  severity: 'info' | 'warning' | 'critical';
  statement: string;
  action: string;
  date?: string;
}

export interface WeatherForecastResponse {
  place: SavedPlaceItem;
  weather_api_enabled: boolean;
  forecast: ForecastDailyItem[];
  advisories: WeatherAdvisoryItem[];
  as_of: string | null;
  stale: boolean;
}

export interface WeatherAdvisoriesResponse {
  place: SavedPlaceItem;
  weather_api_enabled: boolean;
  advisories: WeatherAdvisoryItem[];
  as_of: string | null;
  stale: boolean;
}

export function formatWeatherNumber(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= -990) {
    return '-';
  }
  return `${formatNumber(val)}${suffix}`;
}

export function usePlaces(enabled = true) {
  return useQuery({
    queryKey: ['places'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<SavedPlaceItem[]>>('/places');
      return res.data.data;
    }
  });
}

export function usePlaceSearch(q: string) {
  return useQuery({
    queryKey: ['places-search', q],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PlaceSearchResult[]>>('/places/search', {
        params: { q }
      });
      return res.data.data;
    }
  });
}

export function useCreatePlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      label: string;
      lat: number;
      lng: number;
      source?: string;
      accuracy_m?: number | null;
      is_default?: boolean;
    }) => {
      const res = await apiClient.post<ApiEnvelope<SavedPlaceItem>>('/places', payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['places'] });
      void queryClient.invalidateQueries({ queryKey: ['places-search'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-current'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-forecast'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-advisories'] });
    }
  });
}

export function useSetDefaultPlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (placeId: string) => {
      const res = await apiClient.post<ApiEnvelope<SavedPlaceItem>>(`/places/${placeId}/default`);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['places'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-current'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-forecast'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-advisories'] });
    }
  });
}

export function useDeletePlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (placeId: string) => {
      const res = await apiClient.delete<ApiEnvelope<{ deleted: boolean; id: string }>>(
        `/places/${placeId}`
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['places'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-current'] });
      void queryClient.invalidateQueries({ queryKey: ['weather-forecast'] });
    }
  });
}

export function useWeatherCurrent(placeId?: string, enabled = true) {
  return useQuery({
    queryKey: ['weather-current', placeId ?? 'default'],
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CurrentWeatherResponse>>('/weather/current', {
        params: placeId ? { place_id: placeId } : {}
      });
      return res.data.data;
    }
  });
}

export function useWeatherForecast(placeId?: string, days = 7, enabled = true) {
  return useQuery({
    queryKey: ['weather-forecast', placeId ?? 'default', days],
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WeatherForecastResponse>>('/weather/forecast', {
        params: {
          days,
          ...(placeId ? { place_id: placeId } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useWeatherAdvisories(placeId?: string, cycleId?: string, enabled = true) {
  return useQuery({
    queryKey: ['weather-advisories', placeId ?? 'default', cycleId ?? ''],
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WeatherAdvisoriesResponse>>(
        '/weather/advisories',
        {
          params: {
            ...(placeId ? { place_id: placeId } : {}),
            ...(cycleId ? { cycle_id: cycleId } : {})
          }
        }
      );
      return res.data.data;
    }
  });
}
