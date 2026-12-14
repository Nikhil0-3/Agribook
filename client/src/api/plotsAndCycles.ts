import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';

export interface ApiEnvelope<T> {
  data: T;
  meta?: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface PlotActiveCycle {
  id: string;
  crop_name: string;
  variety: string;
  mode: 'batch' | 'orchard';
  season_label: string;
  status: 'planned' | 'active' | 'harvested' | 'settled';
  planting_date: string;
  expected_harvest_date: string | null;
  has_partnership: boolean;
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
}

export interface PlotItem {
  id: string;
  farm_id: string;
  name: string;
  survey_no: string;
  area: number;
  area_unit: 'guntha' | 'acre' | 'hectare';
  village: string;
  soil_type: string;
  ownership: 'owned' | 'leased' | 'sharecrop';
  lease_rent_paise: number;
  notes: string;
  is_active: boolean;
  active_cycle: PlotActiveCycle | null;
}

export interface PlotCycleRow {
  id: string;
  plot_id: string;
  crop_name: string;
  variety: string;
  mode: 'batch' | 'orchard';
  season_label: string;
  status: 'planned' | 'active' | 'harvested' | 'settled';
  planting_date: string;
  expected_harvest_date: string | null;
  has_partnership: boolean;
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
}

export interface PlotDetail extends Omit<PlotItem, 'active_cycle'> {
  cycles: PlotCycleRow[];
}

export interface CropMasterItem {
  id: string;
  name: string;
  names: LocalizedNamesMap;
  default_mode: 'batch' | 'orchard';
  sale_unit: 'kg' | 'quintal' | 'dozen' | 'tonne';
  is_perennial: boolean;
  typical_days: number;
}

export interface CycleListItem {
  id: string;
  plot_id: string;
  plot_name: string | null;
  plot_area_unit: string | null;
  crop_id: string | null;
  crop_name: string;
  crop_names?: LocalizedNamesMap | null;
  variety: string;
  mode: 'batch' | 'orchard';
  season_label: string;
  planting_date: string;
  expected_harvest_date: string | null;
  end_date: string | null;
  area: number;
  status: 'planned' | 'active' | 'harvested' | 'settled';
  has_partnership: boolean;
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
}

export interface CycleSummary {
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
  partner_count: number;
  worker_days: number;
  last_activity_date: string | null;
}

export interface OrchardYearItem {
  crop_year: number;
  expense_count: number;
  total_expenses_paise: number;
  establishment_paise: number;
  maintenance_paise: number;
  revenue_count: number;
  total_revenue_paise: number;
  net_paise: number;
  harvest_kg: number;
  cost_per_kg_paise: number | null;
  has_harvest: boolean;
  first_activity: string | null;
  last_activity: string | null;
}

export interface OrchardCumulativePoint {
  crop_year: number;
  cumulative_expenses_paise: number;
  cumulative_revenue_paise: number;
  cumulative_net_paise: number;
}

export interface OrchardSummaryData {
  years: OrchardYearItem[];
  lifetime: {
    total_expenses_paise: number;
    total_revenue_paise: number;
    net_paise: number;
    harvest_kg: number;
    cost_per_kg_paise: number | null;
    year_count: number;
    first_year: number | null;
    last_year: number | null;
  };
  cumulative: OrchardCumulativePoint[];
  break_even_year: number | null;
  establishment_paise: number;
  maintenance_paise: number;
  average_annual_maintenance_paise: number;
}

export interface CostBreakdownItem {
  category_id: string;
  category_name: string;
  names: LocalizedNamesMap | null;
  group: string;
  total_paise: number;
  count: number;
}

export interface CycleActivityItem {
  id: string;
  type: 'expense' | 'sale' | 'attendance';
  date: string;
  title: string;
  subtitle: string;
  amount_paise: number;
  tone: 'expense' | 'sale' | 'labour';
}

export interface YieldEstimateItem {
  cycle_id: string;
  crop_key: string;
  status: 'ready' | 'insufficient_data';
  source: 'own_history' | 'reference_table' | null;
  area_acres: number;
  yield_kg_per_acre: number;
  history_cycles_count: number;
  low_kg: number;
  expected_kg: number;
  high_kg: number;
  low_qtl: number;
  expected_qtl: number;
  high_qtl: number;
  basis_line: LocalizedNamesMap;
  computed_at: string;
  reason?: string;
}

export interface CycleDetail extends CycleListItem {
  plot_village: string | null;
  crop_names: LocalizedNamesMap | null;
  crop_sale_unit: string | null;
  notes: string;
  damage_description?: string;
  summary: CycleSummary;
  cost_breakdown: CostBreakdownItem[];
  recent_activity: CycleActivityItem[];
  yield_estimate?: YieldEstimateItem | null;
}

export interface PlotFormInput {
  name: string;
  survey_no?: string;
  area: number;
  area_unit: 'guntha' | 'acre' | 'hectare';
  village?: string;
  soil_type?: string;
  ownership: 'owned' | 'leased' | 'sharecrop';
  lease_rent_paise?: number;
  notes?: string;
}

export interface CreateCycleInput {
  plot_id: string;
  crop_id: string | null;
  crop_name: string;
  variety?: string;
  mode: 'batch' | 'orchard';
  season_label?: string;
  planting_date: string;
  expected_harvest_date?: string | null;
  area: number;
  has_partnership: boolean;
  notes?: string;
}

export function usePlots(season?: string) {
  return useQuery({
    queryKey: ['plots', season ?? 'all'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PlotItem[]>>('/plots', {
        params: {
          limit: 200,
          ...(season && season !== 'all' ? { season } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function usePlotDetail(plotId: string | undefined, season?: string) {
  return useQuery({
    queryKey: ['plot', plotId, season ?? 'all'],
    enabled: Boolean(plotId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PlotDetail>>(`/plots/${plotId}`, {
        params: season && season !== 'all' ? { season } : undefined
      });
      return res.data.data;
    }
  });
}

export function useCreatePlot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: PlotFormInput) => {
      const res = await apiClient.post<ApiEnvelope<PlotItem>>('/plots', payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
    }
  });
}

export function useUpdatePlot(plotId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<PlotFormInput>) => {
      const res = await apiClient.patch<ApiEnvelope<PlotItem>>(`/plots/${plotId}`, payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['plot', plotId] });
    }
  });
}

export function useArchivePlot(plotId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiClient.delete<ApiEnvelope<{ id: string; is_active: boolean }>>(
        `/plots/${plotId}`,
        { data: { reason } }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
    }
  });
}

export function useCropMaster() {
  return useQuery({
    queryKey: ['crops-master'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CropMasterItem[]>>('/crops/master');
      return res.data.data;
    }
  });
}

export function useCycleSeasons() {
  return useQuery({
    queryKey: ['cycle-seasons'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<string[]>>('/cycles/seasons');
      return res.data.data;
    }
  });
}

export function useCycles(season?: string, plotId?: string) {
  return useQuery({
    queryKey: ['cycles', season ?? 'all', plotId ?? ''],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CycleListItem[]>>('/cycles', {
        params: {
          limit: 200,
          ...(season && season !== 'all' ? { season } : {}),
          ...(plotId ? { plot_id: plotId } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useCycleDetail(cycleId: string | undefined) {
  return useQuery({
    queryKey: ['cycle', cycleId],
    enabled: Boolean(cycleId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CycleDetail>>(`/cycles/${cycleId}`);
      return res.data.data;
    }
  });
}

export function useCycleYears(cycleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['cycle-years', cycleId],
    enabled: Boolean(cycleId) && enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<OrchardYearItem[]>>(`/cycles/${cycleId}/years`);
      return res.data.data;
    }
  });
}

export function useOrchardSummary(cycleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['orchard-summary', cycleId],
    enabled: Boolean(cycleId) && enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<OrchardSummaryData>>(
        `/cycles/${cycleId}/orchard-summary`
      );
      return res.data.data;
    }
  });
}

export function useCreateCycle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateCycleInput) => {
      const res = await apiClient.post<ApiEnvelope<CycleListItem>>('/cycles', payload);
      return res.data.data;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['plot', created.plot_id] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function useUpdateCycle(cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<CreateCycleInput> & { damage_description?: string }) => {
      const res = await apiClient.patch<ApiEnvelope<CycleListItem>>(`/cycles/${cycleId}`, payload);
      return res.data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['plot', updated.plot_id] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function useCloseCycle(cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiClient.post<ApiEnvelope<CycleListItem>>(`/cycles/${cycleId}/close`, {});
      return res.data.data;
    },
    onSuccess: (closed) => {
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['plot', closed.plot_id] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function useHarvestCycle(cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiClient.post<ApiEnvelope<CycleListItem>>(`/cycles/${cycleId}/harvest`, {});
      return res.data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['plot', updated.plot_id] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function useDeleteCycle(cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason?: string) => {
      const res = await apiClient.delete<ApiEnvelope<CycleListItem>>(`/cycles/${cycleId}`, {
        data: reason ? { reason } : {}
      });
      return res.data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['plot', updated.plot_id] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}
