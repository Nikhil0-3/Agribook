import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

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
  change_paise: number;
  unit: string;
  fetched_at: string;
}

export interface MarketPricesResponse {
  items: MarketPriceRow[];
  arrival_date: string | null;
  fetched_at: string | null;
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

export interface MarketRefreshSummary {
  farm_id: string;
  skipped: boolean;
  cooldown_active: boolean;
  commodities_synced: string[];
  rows_upserted: number;
  duration_ms: number;
  fetched_at: string;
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
  params: { commodity?: string; district?: string; date?: string },
  enabled = true
) {
  return useQuery({
    queryKey: ['market-prices', params],
    enabled,
    queryFn: async () => {
      try {
        const res = await apiClient.get<ApiEnvelope<MarketPricesResponse>>('/market/prices', {
          params: {
            limit: 100,
            ...(params.commodity ? { commodity: params.commodity } : {}),
            ...(params.district ? { district: params.district } : {}),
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

export function useRefreshMarket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiClient.post<ApiEnvelope<MarketRefreshSummary>>('/market/refresh');
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['market-prices'] });
      void queryClient.invalidateQueries({ queryKey: ['market-your-crops'] });
      void queryClient.invalidateQueries({ queryKey: ['market-commodities'] });
      void queryClient.invalidateQueries({ queryKey: ['market-districts'] });
      void queryClient.invalidateQueries({ queryKey: ['market-trend'] });
    }
  });
}
