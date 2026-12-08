import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export interface SprayLogItem {
  id: string;
  farm_id: string;
  cycle_id: string;
  plot_id: string | null;
  applied_on: string;
  chemical_name: string;
  dose: number;
  dose_unit: string;
  water_litres: number;
  phi_days: number;
  safe_harvest_date: string;
  applied_by: string;
  notes: string;
  photo_url: string;
  status: 'posted' | 'void';
  void_reason: string;
  is_phi_active: boolean;
  days_remaining: number;
}

export interface CreateSprayPayload {
  client_uuid?: string;
  cycle_id: string;
  plot_id?: string | null;
  applied_on: string;
  chemical_name: string;
  dose?: number;
  dose_unit?: string;
  water_litres?: number;
  phi_days: number;
  applied_by?: string;
  notes?: string;
  photo_url?: string;
}

export function useSprays(cycleId: string | undefined, includeVoid = false) {
  return useQuery({
    queryKey: ['sprays', cycleId ?? 'all', includeVoid ? 'all' : 'active'],
    enabled: Boolean(cycleId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<SprayLogItem[]>>('/sprays', {
        params: {
          limit: 200,
          cycle_id: cycleId,
          ...(includeVoid ? { status: 'all' } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useCreateSpray() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateSprayPayload) => {
      const res = await apiClient.post<ApiEnvelope<SprayLogItem>>('/sprays', payload);
      return res.data.data;
    },
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['sprays', vars.cycle_id] });
      void queryClient.invalidateQueries({ queryKey: ['cycle', vars.cycle_id] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['weather'] });
    }
  });
}

export function useVoidSpray(cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string }) => {
      const res = await apiClient.post<ApiEnvelope<SprayLogItem>>(
        `/sprays/${params.id}/void`,
        { reason: params.reason }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sprays', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['weather'] });
    }
  });
}
