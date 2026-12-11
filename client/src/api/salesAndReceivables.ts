import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export const DEDUCTION_TYPES = [
  'transport',
  'commission',
  'hamali',
  'weighing_shortage',
  'market_fee',
  'grading_loss',
  'other'
] as const;

export type DeductionType = (typeof DEDUCTION_TYPES)[number];

export interface SaleDeductionItem {
  type: DeductionType;
  amount_paise: number;
  note?: string;
}

export interface SalePhiWarning {
  code: 'SPRAY_PHI_WARNING';
  chemical_name: string;
  applied_on: string;
  phi_days: number;
  safe_harvest_date: string;
  days_remaining: number;
  message: string;
}

export interface SaleItem {
  id: string;
  cycle_id: string;
  crop_name: string | null;
  plot_id: string | null;
  plot_name: string | null;
  sale_date: string;
  buyer_name: string;
  buyer_type: 'trader' | 'mandi' | 'direct' | 'export';
  lot_no: string;
  grade: 'A' | 'B' | 'other';
  quantity: number;
  unit: string;
  rate_paise: number;
  gross_paise: number;
  deductions: SaleDeductionItem[];
  deductions_total_paise: number;
  net_paise: number;
  received_by_user_id: string | null;
  receiver_name: string | null;
  payment_status: 'unpaid' | 'partial' | 'paid';
  vehicle_no: string;
  status: 'draft' | 'posted' | 'reversed' | 'void';
  void_reason: string;
  is_reversal?: boolean;
  reversal_of?: string | null;
  reversed_by_id?: string | null;
  reversal_reason?: string;
  received_paise: number;
  outstanding_paise: number;
  phi_warning?: SalePhiWarning;
}

export interface ReceivablesBuyerGroup {
  buyer_name: string;
  buyer_type: string;
  outstanding_paise: number;
  oldest_sale_date: string;
  oldest_age_days: number;
  bucket_0_15_paise: number;
  bucket_16_30_paise: number;
  bucket_31_60_paise: number;
  bucket_60_plus_paise: number;
  sales: Array<{
    id: string;
    sale_date: string;
    crop_name: string | null;
    net_paise: number;
    received_paise: number;
    outstanding_paise: number;
    age_days: number;
    payment_status: string;
  }>;
}

export interface ReceivablesData {
  summary: {
    bucket_0_15_paise: number;
    bucket_16_30_paise: number;
    bucket_31_60_paise: number;
    bucket_60_plus_paise: number;
    total_outstanding_paise: number;
  };
  buyers: ReceivablesBuyerGroup[];
}

export interface PriceCompareData {
  cycle_id: string;
  crop_name: string;
  farm_realised_rate_per_quintal_paise: number;
  mandi_modal_rate_per_quintal_paise: number | null;
  difference_per_quintal_paise: number | null;
  mandi_market: string | null;
  mandi_date: string | null;
}

export interface CreateSalePayload {
  client_uuid?: string;
  cycle_id: string;
  plot_id?: string | null;
  sale_date: string;
  buyer_name: string;
  buyer_type: 'trader' | 'mandi' | 'direct' | 'export';
  lot_no?: string;
  grade: 'A' | 'B' | 'other';
  quantity: number;
  unit: string;
  rate_paise: number;
  deductions: SaleDeductionItem[];
  received_by_user_id: string;
  vehicle_no?: string;
}

export function useSales(filters: {
  cycle_id?: string;
  crop_year?: number;
  buyer_name?: string;
  payment_status?: string;
  status?: string;
}) {
  return useQuery({
    queryKey: ['sales', filters],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<SaleItem[]>>('/sales', {
        params: {
          limit: 200,
          ...(filters.cycle_id ? { cycle_id: filters.cycle_id } : {}),
          ...(typeof filters.crop_year === 'number' ? { crop_year: filters.crop_year } : {}),
          ...(filters.buyer_name ? { buyer_name: filters.buyer_name } : {}),
          ...(filters.payment_status ? { payment_status: filters.payment_status } : {}),
          ...(filters.status ? { status: filters.status } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useCreateSale() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalErrorToast: true },
    mutationFn: async (payload: CreateSalePayload) => {
      const res = await apiClient.post<ApiEnvelope<SaleItem>>('/sales', payload);
      return res.data.data;
    },
    onSuccess: async (_data, vars) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sales'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['receivables'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['cycle', vars.cycle_id], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['cycles'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['cycle-ledger'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['partnership-ledger'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['partnership-fairness'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['cycle-partners'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['partnership'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['partner-mine'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'], refetchType: 'all' })
      ]);
      void queryClient.invalidateQueries({ queryKey: ['price-compare', vars.cycle_id] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-years', vars.cycle_id] });
      void queryClient.invalidateQueries({ queryKey: ['orchard-summary', vars.cycle_id] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
    }
  });
}

export function useVoidSale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string }) => {
      const res = await apiClient.post(`/sales/${params.id}/void`, {
        reason: params.reason
      });
      return res.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['receivables'] });
      void queryClient.invalidateQueries({ queryKey: ['price-compare'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-years'] });
      void queryClient.invalidateQueries({ queryKey: ['orchard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-fairness'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
    }
  });
}

export function useRecordSaleReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      saleId: string;
      amount_paise: number;
      mode: 'cash' | 'upi' | 'bank';
      received_on: string;
      reference?: string;
    }) => {
      const res = await apiClient.post(`/sales/${params.saleId}/receipts`, {
        amount_paise: params.amount_paise,
        mode: params.mode,
        received_on: params.received_on,
        reference: params.reference
      });
      return res.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['receivables'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
    }
  });
}

export function useReverseSale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string; reversal_date?: string }) => {
      const res = await apiClient.post<ApiEnvelope<{ original: SaleItem; reversal: SaleItem }>>(
        `/sales/${params.id}/reverse`,
        {
          reason: params.reason,
          ...(params.reversal_date ? { reversal_date: params.reversal_date } : {})
        }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['receivables'] });
      void queryClient.invalidateQueries({ queryKey: ['price-compare'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-years'] });
      void queryClient.invalidateQueries({ queryKey: ['orchard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-fairness'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
    }
  });
}

export function useReceivables() {
  return useQuery({
    queryKey: ['receivables'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<ReceivablesData>>('/receivables');
      return res.data.data;
    }
  });
}

export function usePriceCompare(cycleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['price-compare', cycleId],
    enabled: Boolean(cycleId) && enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PriceCompareData>>('/reports/price-compare', {
        params: { cycle_id: cycleId }
      });
      return res.data.data;
    }
  });
}
