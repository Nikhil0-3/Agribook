import type { QueryClient } from '@tanstack/react-query';
import { apiClient } from '../api/client';

const PREFETCH_STALE_MS = 30_000;

export function prefetchRouteData(
  queryClient: QueryClient,
  routePath: string,
  season: string
): void {
  const cleanPath = routePath.split('?')[0] ?? routePath;

  if (cleanPath === '/' || cleanPath === '/dashboard') {
    void queryClient.prefetchQuery({
      queryKey: ['dashboard', season],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/dashboard', {
          params: season && season !== 'all' ? { season } : undefined
        });
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/plots')) {
    void queryClient.prefetchQuery({
      queryKey: ['plots', season],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/plots', {
          params: season && season !== 'all' ? { season } : undefined
        });
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/crops')) {
    void queryClient.prefetchQuery({
      queryKey: ['cycles', season],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/cycles', {
          params: { limit: 100 }
        });
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/expenses')) {
    void queryClient.prefetchQuery({
      queryKey: ['expenses', {}],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/expenses', {
          params: { limit: 100 }
        });
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/workers')) {
    void queryClient.prefetchQuery({
      queryKey: ['workers'],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/workers', {
          params: { limit: 100 }
        });
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/partners')) {
    void queryClient.prefetchQuery({
      queryKey: ['partners-directory'],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/partnerships/partners');
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/market')) {
    void queryClient.prefetchQuery({
      queryKey: ['market-commodities'],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/market/commodities');
        return res.data.data;
      }
    });
    return;
  }

  if (cleanPath.startsWith('/settings')) {
    void queryClient.prefetchQuery({
      queryKey: ['farm-users'],
      staleTime: PREFETCH_STALE_MS,
      queryFn: async () => {
        const res = await apiClient.get<{ data: unknown }>('/auth/users', {
          params: { limit: 100 }
        });
        return res.data.data;
      }
    });
  }
}
