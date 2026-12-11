import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';
import type { LedgerEntryType } from './typesAlias';
import { useAuthStore } from '../stores/authStore';

export type PartnerPendingOutcome = {
  mode: 'pending';
  change_request: { id: string; status: string };
};

export function isPartnerPendingOutcome(value: unknown): value is PartnerPendingOutcome {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'mode' in value &&
      (value as { mode?: string }).mode === 'pending'
  );
}

export interface ExpenseAllocationItem {
  id: string;
  party_type: 'farmer' | 'partner';
  party_user_id: string;
  share_pct: number;
  amount_paise: number;
  rule_snapshot: {
    farmer_pct: number;
    partner_pct: number;
    effective_from: string;
  };
}

export interface ExpenseItem {
  id: string;
  farm_id: string;
  cycle_id: string;
  plot_id: string | null;
  plot_name: string | null;
  crop_name: string | null;
  category_id: string;
  category_name: string | null;
  category_local_name: string | null;
  category_group: string | null;
  description: string;
  amount_paise: number;
  paid_by_user_id: string;
  payer_name: string | null;
  paid_from: 'cash' | 'bank' | 'upi' | 'credit';
  bill_no: string;
  bill_photo_url: string;
  expense_date: string;
  is_labour: boolean;
  replaces_expense_id: string | null;
  status: 'draft' | 'posted' | 'void';
  void_reason: string;
  allocations: ExpenseAllocationItem[];
}

export interface ExpenseFilterParams {
  cycle_id?: string;
  category_id?: string;
  paid_by_user_id?: string;
  crop_year?: number;
  date_from?: string;
  date_to?: string;
  status?: string;
}

export interface CreateExpensePayload {
  client_uuid?: string;
  cycle_id: string;
  plot_id?: string | null;
  category_id: string;
  description?: string;
  amount_paise: number;
  paid_by_user_id: string;
  paid_from?: 'cash' | 'bank' | 'upi' | 'credit';
  bill_no?: string;
  bill_photo_url?: string;
  expense_date: string;
}

export interface LedgerLineItem {
  id: string;
  farm_id: string;
  partnership_id: string;
  entry_date: string;
  type: LedgerEntryType;
  ref_type: string;
  ref_id: string | null;
  debit_paise: number;
  credit_paise: number;
  running_balance_paise: number;
  narration: string;
  is_reversal: boolean;
  status: 'draft' | 'posted' | 'void';
  created_at: string;
}

export interface LedgerIntegrityReport {
  partnership_id: string;
  ok: boolean;
  verified_count: number;
  total_entries: number;
  head_hash: string;
  broken_entry: {
    id: string;
    index: number;
    entry_date: string;
    narration: string;
    expected_prev_hash: string;
    actual_prev_hash: string;
    expected_record_hash: string;
    actual_record_hash: string;
    reason: string;
  } | null;
}

export interface PartnerStatementData {
  partnership: {
    id: string;
    cycle_id: string;
    partner_user_id: string;
    partner_name: string;
    partner_phone: string;
    revenue_share_pct: number;
    start_date: string;
    end_date: string | null;
    status: 'draft' | 'active' | 'closed';
    settled_at: string | null;
    settled_paise: number;
    settlement_note: string;
    balance_paise?: number;
    settlement_status?: '' | 'pending' | 'attested' | 'disputed';
    settlement_proposed_at?: string | null;
    settlement_dispute_deadline_at?: string | null;
    settlement_dispute_reason?: string;
    settlement_disputed_at?: string | null;
    owner_attested_at?: string | null;
    owner_attested_by?: string | null;
    owner_attested_method?: string;
    partner_attested_at?: string | null;
    partner_attested_by?: string | null;
    partner_attested_method?: string;
  };
  cycle: {
    id: string;
    crop_name: string;
    season_label: string;
    status: string;
    planting_date: string;
  } | null;
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  lines: LedgerLineItem[];
  total_debit_paise: number;
  total_credit_paise: number;
  balance_paise: number;
  summary_sentence: string;
  integrity?: LedgerIntegrityReport;
}

export function useExpenses(filters: ExpenseFilterParams) {
  return useQuery({
    queryKey: ['expenses', filters],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<ExpenseItem[]>>('/expenses', {
        params: {
          limit: 200,
          ...(filters.cycle_id ? { cycle_id: filters.cycle_id } : {}),
          ...(filters.category_id ? { category_id: filters.category_id } : {}),
          ...(filters.paid_by_user_id ? { paid_by_user_id: filters.paid_by_user_id } : {}),
          ...(typeof filters.crop_year === 'number' ? { crop_year: filters.crop_year } : {}),
          ...(filters.date_from ? { date_from: filters.date_from } : {}),
          ...(filters.date_to ? { date_to: filters.date_to } : {}),
          ...(filters.status ? { status: filters.status } : {})
        }
      });
      return res.data.data;
    }
  });
}

async function invalidateExpenseAndLedgerQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  refreshAuthContext: () => Promise<void>,
  cycleId?: string
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['expenses'], refetchType: 'all' }),
    queryClient.invalidateQueries({
      queryKey: cycleId ? ['cycle', cycleId] : ['cycle'],
      refetchType: 'all'
    }),
    queryClient.invalidateQueries({ queryKey: ['cycles'], refetchType: 'all' }),
    queryClient.invalidateQueries({
      queryKey: cycleId ? ['cycle-years', cycleId] : ['cycle-years'],
      refetchType: 'all'
    }),
    queryClient.invalidateQueries({
      queryKey: cycleId ? ['orchard-summary', cycleId] : ['orchard-summary'],
      refetchType: 'all'
    }),
    queryClient.invalidateQueries({ queryKey: ['cycle-ledger'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['cycle-partners'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['partnership'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['partnership-ledger'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['partnership-fairness'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['plots'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['requests'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['partner-mine'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['partners-directory'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'], refetchType: 'all' }),
    queryClient.invalidateQueries({ queryKey: ['reports'], refetchType: 'all' }),
    refreshAuthContext()
  ]);
}

export function useCreateExpense() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (payload: CreateExpensePayload) => {
      const res = await apiClient.post<ApiEnvelope<ExpenseItem | PartnerPendingOutcome>>(
        '/expenses',
        payload
      );
      return res.data.data;
    },
    onSuccess: async (_data, variables) => {
      await invalidateExpenseAndLedgerQueries(queryClient, refreshAuthContext, variables.cycle_id);
    }
  });
}

export function useUpdateExpense() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<CreateExpensePayload> }) => {
      const res = await apiClient.patch<ApiEnvelope<ExpenseItem | PartnerPendingOutcome>>(
        `/expenses/${params.id}`,
        params.patch
      );
      return res.data.data;
    },
    onSuccess: async (_data, variables) => {
      await invalidateExpenseAndLedgerQueries(
        queryClient,
        refreshAuthContext,
        variables.patch.cycle_id
      );
    }
  });
}

export function useVoidExpense() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (params: { id: string; reason: string }) => {
      const res = await apiClient.post<ApiEnvelope<ExpenseItem | PartnerPendingOutcome>>(
        `/expenses/${params.id}/void`,
        { reason: params.reason }
      );
      return res.data.data;
    },
    onSuccess: async () => {
      await invalidateExpenseAndLedgerQueries(queryClient, refreshAuthContext);
    }
  });
}

export function useCycleLedgers(cycleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['cycle-ledger', cycleId],
    enabled: Boolean(cycleId) && enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnerStatementData[]>>(
        `/cycles/${cycleId}/ledger`
      );
      return res.data.data;
    }
  });
}

export function usePartnershipLedger(partnershipId: string | undefined) {
  return useQuery({
    queryKey: ['partnership-ledger', partnershipId],
    enabled: Boolean(partnershipId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnerStatementData>>(
        `/partnerships/${partnershipId}/ledger`
      );
      return res.data.data;
    }
  });
}

export function useRecordManualLedger(partnershipId: string, cycleId: string) {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (payload: {
      type: 'cash_advance' | 'cash_received' | 'capital_in' | 'adjustment';
      amount_paise: number;
      entry_date: string;
      narration: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<LedgerLineItem>>(
        `/partnerships/${partnershipId}/ledger`,
        payload
      );
      return res.data.data;
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateExpenseAndLedgerQueries(queryClient, refreshAuthContext, cycleId),
        queryClient.invalidateQueries({
          queryKey: ['partnership-ledger', partnershipId],
          refetchType: 'all'
        })
      ]);
    }
  });
}

export function useSettlePartnershipLedger(partnershipId: string, cycleId: string) {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (payload: {
      amount_paise: number;
      mode: 'cash' | 'upi' | 'bank';
      date: string;
      note?: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<PartnerStatementData>>(
        `/partnerships/${partnershipId}/settle`,
        payload
      );
      return res.data.data;
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateExpenseAndLedgerQueries(queryClient, refreshAuthContext, cycleId),
        queryClient.invalidateQueries({
          queryKey: ['partnership-ledger', partnershipId],
          refetchType: 'all'
        }),
        queryClient.invalidateQueries({
          queryKey: ['partnership', partnershipId],
          refetchType: 'all'
        })
      ]);
    }
  });
}

export function useVerifyLedgerIntegrity() {
  return useMutation({
    mutationFn: async (partnershipId: string) => {
      const res = await apiClient.get<ApiEnvelope<LedgerIntegrityReport>>(
        `/partnerships/${partnershipId}/verify-integrity`
      );
      return res.data.data;
    }
  });
}

export function useConfirmPartnershipSettlement(partnershipId: string, cycleId?: string) {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (payload: { method?: string } = {}) => {
      const res = await apiClient.post<ApiEnvelope<PartnerStatementData>>(
        `/partnerships/${partnershipId}/settlement/confirm`,
        payload
      );
      return res.data.data;
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateExpenseAndLedgerQueries(queryClient, refreshAuthContext, cycleId),
        queryClient.invalidateQueries({
          queryKey: ['partnership-ledger', partnershipId],
          refetchType: 'all'
        }),
        queryClient.invalidateQueries({
          queryKey: ['partnership', partnershipId],
          refetchType: 'all'
        })
      ]);
    }
  });
}

export function useDisputePartnershipSettlement(partnershipId: string, cycleId?: string) {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (payload: { reason: string; method?: string }) => {
      const res = await apiClient.post<ApiEnvelope<PartnerStatementData>>(
        `/partnerships/${partnershipId}/settlement/dispute`,
        payload
      );
      return res.data.data;
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateExpenseAndLedgerQueries(queryClient, refreshAuthContext, cycleId),
        queryClient.invalidateQueries({
          queryKey: ['partnership-ledger', partnershipId],
          refetchType: 'all'
        }),
        queryClient.invalidateQueries({
          queryKey: ['partnership', partnershipId],
          refetchType: 'all'
        })
      ]);
    }
  });
}
