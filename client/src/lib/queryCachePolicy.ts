import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * Query key root prefixes that carry live monetary figures (balances, ledgers,
 * statements, receivables, dashboard KPIs, and cycle totals).
 * These are excluded from localStorage query-cache persistence and always refetch on mount.
 */
export const MONEY_QUERY_KEY_PREFIXES = new Set<string>([
  'dashboard',
  'cycle-ledger',
  'partnership-ledger',
  'partnership-fairness',
  'cycle-partners',
  'partnership',
  'partner-mine',
  'reports',
  'receivables',
  'price-compare',
  'worker-ledger',
  'workers',
  'worker',
  'worker-payments',
  'worker-app-month',
  'attendance',
  'cycle',
  'cycles',
  'plots',
  'plot'
]);

export function isMoneyQueryKey(queryKey: readonly unknown[]): boolean {
  const head = queryKey[0];
  return typeof head === 'string' && MONEY_QUERY_KEY_PREFIXES.has(head);
}

export function shouldDehydrateMoneyAwareQuery(query: Query): boolean {
  return query.state.status === 'success' && !isMoneyQueryKey(query.queryKey);
}

export function applyMoneyQueryDefaults(queryClient: QueryClient): void {
  for (const prefix of MONEY_QUERY_KEY_PREFIXES) {
    queryClient.setQueryDefaults([prefix], {
      staleTime: 0,
      gcTime: 5 * 60_000,
      refetchOnMount: 'always',
      refetchOnReconnect: 'always',
      networkMode: 'always'
    });
  }
}
