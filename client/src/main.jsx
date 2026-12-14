import React from 'react';
import ReactDOM from 'react-dom/client';
import { MutationCache, QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { registerSW } from 'virtual:pwa-register';
import { toast } from 'sonner';
import i18n from './lib/i18n';
import { applyMoneyQueryDefaults, shouldDehydrateMoneyAwareQuery } from './lib/queryCachePolicy';
import { registerSessionResetHandler, warmupServerHealth } from './stores/authStore';
import { syncDocumentUiPreferences } from './stores/uiStore';
import { usePwaUpdateStore } from './stores/pwaUpdateStore';
import App from './App.jsx';
import './globals.css';

// Sync dark mode and accessible text scale immediately before initial render
syncDocumentUiPreferences();
// Wake the API server immediately while the user reads or enters credentials
warmupServerHealth();

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const QUERY_CACHE_KEY = 'krishios_query_cache_v1';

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
    onError: (error, _variables, _context, mutation) => {
      if (mutation?.meta?.suppressGlobalErrorToast) {
        return;
      }
      const msg = extractSafeErrorMessage(error);
      toast.error(msg, { id: `mut-err-${msg}` });
    }
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: TWENTY_FOUR_HOURS_MS,
      retry: (failureCount, error) => {
        const status =
          error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
            ? error.status
            : undefined;
        if (typeof status === 'number' && status < 500) {
          return false;
        }
        return failureCount < 1;
      },
      networkMode: 'offlineFirst'
    },
    mutations: {
      retry: false,
      networkMode: 'always'
    }
  }
});

applyMoneyQueryDefaults(queryClient);

registerSessionResetHandler(() => {
  void queryClient.cancelQueries();
  queryClient.clear();
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(QUERY_CACHE_KEY);
  }
});

const persister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: QUERY_CACHE_KEY
});

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    usePwaUpdateStore.getState().setUpdateAvailable(() => updateSW(true));
  }
});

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
