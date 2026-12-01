import React from 'react';
import ReactDOM from 'react-dom/client';
import { MutationCache, QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { registerSW } from 'virtual:pwa-register';
import { toast } from 'sonner';
import i18n from './lib/i18n';
import { applyMoneyQueryDefaults, shouldDehydrateMoneyAwareQuery } from './lib/queryCachePolicy';
import App from './App.jsx';
import './globals.css';
import './index.css';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function extractSafeErrorMessage(error) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    const trimmed = error.message.trim();
    if (trimmed && !trimmed.startsWith('[object')) {
      return trimmed;
    }
  }
  return i18n.t('errorBoundary.message');
}

export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error) => {
      const msg = extractSafeErrorMessage(error);
      toast.error(msg, { id: `mut-err-${msg}` });
    }
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: TWENTY_FOUR_HOURS_MS,
      retry: 1,
      networkMode: 'offlineFirst'
    },
    mutations: {
      networkMode: 'always'
    }
  }
});

applyMoneyQueryDefaults(queryClient);

const persister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: 'krishios_query_cache_v1'
});

registerSW({ immediate: true });

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: TWENTY_FOUR_HOURS_MS,
        dehydrateOptions: {
          shouldDehydrateQuery: shouldDehydrateMoneyAwareQuery
        }
      }}
    >
      <App />
    </PersistQueryClientProvider>
  </React.StrictMode>
);
