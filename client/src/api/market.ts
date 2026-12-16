import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export interface RecentPriceCell {
  arrival_date: string;
  present: boolean;
  missing_reason?: 'no_arrivals_reported' | 'no_data';
  modal_paise: number | null;
  delta_paise: number | null;
  delta_pct: number | null;
}

export interface RecentMarketPriceEntry extends RecentPriceCell {
  market: string | null;
  district: string | null;
  min_paise: number | null;
  max_paise: number | null;
  sample_count: number;
  prev_arrival_date: string | null;
}

export interface MarketRecentResponse {
  commodity: {
    commodity_key: string;
    canonical_name: string;
    names: LocalizedNamesMap;
  };
  market: string | null;
  days: number;
  last_sync_at: string | null;
  entries: RecentMarketPriceEntry[];
}

export interface MarketPriceRow {
  id: string;
  commodity: string;
  commodity_key: string;
  market: string;
  district: string;
  state: string;
  variety: string;
  grade: string;
  arrival_date: string;
  min_paise: number;
  max_paise: number;
  modal_paise: number;
  prev_modal_paise: number | null;
  prev_arrival_date?: string | null;
  change_paise: number;
  unit: string;
  fetched_at: string;
  distance_km?: number | null;
  road_distance_km?: number | null;
  transport_paise?: number | null;
  net_paise?: number;
  is_best_price?: boolean;
  recent_days?: RecentPriceCell[];
}

export interface MarketPricesResponse {
  items: MarketPriceRow[];
  arrival_date: string | null;
  fetched_at: string | null;
  last_sync_at?: string | null;
  is_fallback_date: boolean;
}

export interface YourCropMarketRow {
  crop_name: string;
  commodity_key: string;
  market: string | null;
  district: string | null;
  modal_paise: number | null;
  arrival_date: string | null;
  fetched_at: string | null;
}

export interface MarketSearchCommodityItem {
  commodity_key: string;
  canonical_name: string;
  names: LocalizedNamesMap;
  category: 'vegetable' | 'fruit' | 'grain' | 'pulse' | 'spice' | 'other';
  aliases: string[];
  best_modal_paise: number | null;
  best_market: string | null;
  best_district: string | null;
  min_paise: number | null;
  max_paise: number | null;
  market_count: number;
  arrival_date: string | null;
  is_fallback_date: boolean;
}

export interface MarketSearchResponse {
  items: MarketSearchCommodityItem[];
  arrival_date: string | null;
  last_sync_at?: string | null;
  is_fallback_date: boolean;
}

export interface MarketStateTrendPoint {
  arrival_date: string;
  modal_paise: number;
  min_paise: number;
  max_paise: number;
  market_count: number;
}

export interface MarketCommodityDetailResponse {
  commodity: {
    commodity_key: string;
    canonical_name: string;
    names: LocalizedNamesMap;
    category: string;
    aliases: string[];
  };
  arrival_date: string | null;
  fetched_at: string | null;
  last_sync_at?: string | null;
  is_fallback_date: boolean;
  days: number;
  radius_km?: number | null;
  transport_rate_paise_per_qtl_km?: number;
  road_distance_factor?: number;
  total_mandis_all_radii?: number;
  farm_realised_paise_per_quintal: number | null;
  recent_dates?: string[];
  mandis: MarketPriceRow[];
  trend: MarketStateTrendPoint[];
}

export interface MarketMandiItem {
  market: string;
  district: string;
  state: string;
  commodity_count: number;
  latest_arrival_date: string;
  distance_km: number | null;
  road_distance_km?: number | null;
}

export interface MarketTrendPoint {
  arrival_date: string;
  min_paise: number;
  max_paise: number;
  modal_paise: number;
  market: string;
}

export interface MarketTrendResponse {
  commodity: string;
  commodity_key: string;
  market: string;
  days: number;
  arrival_date: string | null;
  fetched_at: string | null;
  farm_realised_paise_per_quintal: number | null;
  points: MarketTrendPoint[];
}

export interface MarketForecastDayItem {
  target_date: string;
  predicted_modal_paise: number;
  lower_paise: number;
  upper_paise: number;
  confidence: 'low' | 'medium';
  computed_at: string;
}

export interface MarketForecastResponse {
  status: 'ok' | 'insufficient_data';
  commodity_key: string;
  commodity: string;
  market: string | null;
  confidence: 'low' | 'medium' | 'insufficient_data';
  days_of_history: number;
  min_required_days: number;
  ma7_paise: number | null;
  ma28_paise: number | null;
  slope_paise_per_day: number | null;
  computed_at: string | null;
  forecast: MarketForecastDayItem[];
}

export interface MarketRefreshSummary {
  farm_id: string;
  mode?: 'live' | 'manual';
  status?: 'succeeded' | 'no_data_from_source' | 'skipped';
  upstream_status?: number | null;
  upstream_body_snippet?: string;
  skipped: boolean;
  cooldown_active: boolean;
  cooldown_remaining_seconds?: number;
  pages_fetched?: number;
  distinct_commodities?: number;
  distinct_markets?: number;
  commodities_synced: string[];
  rows_upserted: number;
  duration_ms: number;
  fetched_at: string;
  last_sync_at?: string | null;
  budget_used?: number;
  budget_limit?: number;
}

function cacheKey(commodity: string, district: string) {
  return `krishios_market_${commodity.toLowerCase()}_${district.toLowerCase()}`;
}

export function useMarketYourCrops(enabled = true) {
  return useQuery({
    queryKey: ['market-your-crops'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<
        ApiEnvelope<{
          items: YourCropMarketRow[];
          arrival_date: string | null;
          fetched_at: string | null;
        }>
      >('/market/your-crops');
      return res.data.data;
    }
  });
}

export function useMarketSearch(
  params: { q?: string; category?: string; district?: string; date?: string },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-search', params],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<MarketSearchResponse>>('/market/search', {
        params: {
          ...(params.q ? { q: params.q } : {}),
          ...(params.category ? { category: params.category } : {}),
          ...(params.district ? { district: params.district } : {}),
          ...(params.date ? { date: params.date } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useMarketCommodityDetail(
  params: { key: string; district?: string; date?: string; days?: number; radius_km?: string },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-commodity-detail', params],
    enabled: enabled && Boolean(params.key),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<MarketCommodityDetailResponse>>(
        `/market/commodity/${encodeURIComponent(params.key)}`,
        {
          params: {
            days: params.days ?? 30,
            radius_km: params.radius_km ?? '150',
            ...(params.district ? { district: params.district } : {}),
            ...(params.date ? { date: params.date } : {})
          }
        }
      );
      return res.data.data;
    }
  });
}

export function useMarketMandis(params: { district?: string; q?: string }, enabled = true) {
  return useQuery({
    queryKey: ['market-mandis', params],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<{ items: MarketMandiItem[] }>>(
        '/market/mandis',
        {
          params: {
            ...(params.district ? { district: params.district } : {}),
            ...(params.q ? { q: params.q } : {})
          }
        }
      );
      return res.data.data;
    }
  });
}

export function useMarketCommodities(enabled = true) {
  return useQuery({
    queryKey: ['market-commodities'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<
        ApiEnvelope<{
          items: Array<{ commodity_key: string; commodity: string; count: number }>;
          arrival_date: string | null;
          fetched_at: string | null;
        }>
      >('/market/commodities');
      return res.data.data;
    }
  });
}

export function useMarketDistricts(commodity?: string, enabled = true) {
  return useQuery({
    queryKey: ['market-districts', commodity],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<
        ApiEnvelope<{
          items: string[];
          arrival_date: string | null;
          fetched_at: string | null;
        }>
      >('/market/districts', {
        params: commodity ? { commodity } : {}
      });
      return res.data.data;
    }
  });
}

export function useMarketPrices(
  params: { commodity?: string; district?: string; market?: string; date?: string },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-prices', params],
    enabled,
    queryFn: async () => {
      try {
        const res = await apiClient.get<ApiEnvelope<MarketPricesResponse>>('/market/prices', {
          params: {
            limit: 200,
            ...(params.commodity ? { commodity: params.commodity } : {}),
            ...(params.district ? { district: params.district } : {}),
            ...(params.market ? { market: params.market } : {}),
            ...(params.date ? { date: params.date } : {})
          }
        });
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(
            cacheKey(params.commodity ?? 'all', params.district ?? 'all'),
            JSON.stringify(res.data.data)
          );
        }
        return res.data.data;
      } catch (err) {
        if (typeof window !== 'undefined') {
          const cached = window.localStorage.getItem(
            cacheKey(params.commodity ?? 'all', params.district ?? 'all')
          );
          if (cached) {
            return JSON.parse(cached) as MarketPricesResponse;
          }
        }
        throw err;
      }
    }
  });
}

export function useMarketTrend(
  params: { commodity: string; market?: string; days?: number },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-trend', params],
    enabled: enabled && Boolean(params.commodity),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<MarketTrendResponse>>('/market/trend', {
        params: {
          commodity: params.commodity,
          days: params.days ?? 30,
          ...(params.market ? { market: params.market } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useMarketRecent(
  params: { commodity: string; market?: string; days?: number },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-recent', params],
    enabled: enabled && Boolean(params.commodity),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<MarketRecentResponse>>('/market/recent', {
        params: {
          commodity: params.commodity,
          days: params.days ?? 3,
          ...(params.market ? { market: params.market } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useMarketForecast(
  params: { commodity: string; market?: string },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-forecast', params],
    enabled: enabled && Boolean(params.commodity),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<MarketForecastResponse>>('/market/forecast', {
        params: {
          commodity: params.commodity,
          ...(params.market ? { market: params.market } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useRefreshMarket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input?: { mode?: 'live' | 'manual' }) => {
      const mode = input?.mode ?? 'manual';
      const res = await apiClient.post<ApiEnvelope<MarketRefreshSummary>>('/market/refresh', {
        mode
      });
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['market-prices'] });
      void queryClient.invalidateQueries({ queryKey: ['market-search'] });
      void queryClient.invalidateQueries({ queryKey: ['market-commodity-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['market-recent'] });
      void queryClient.invalidateQueries({ queryKey: ['market-forecast'] });
      void queryClient.invalidateQueries({ queryKey: ['market-mandis'] });
      void queryClient.invalidateQueries({ queryKey: ['market-your-crops'] });
      void queryClient.invalidateQueries({ queryKey: ['market-commodities'] });
      void queryClient.invalidateQueries({ queryKey: ['market-districts'] });
      void queryClient.invalidateQueries({ queryKey: ['market-trend'] });
    }
  });
}
