import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { App } from './App';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 7 * 86400_000, // keep cached data so the wall display still shows the last known state when offline
      retry: (n, err) => n < 2 && (err as { status?: number }).status !== 401 && (err as { status?: number }).status !== 403,
      refetchOnWindowFocus: false,
      networkMode: 'offlineFirst',
    },
    mutations: { networkMode: 'always' },
  },
});

const persister = createSyncStoragePersister({ storage: window.localStorage, key: 'homehub-cache', throttleTime: 3000 });

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 7 * 86400_000, buster: 'v1',
      dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && !['me', 'timers'].includes(String(q.queryKey[0])) } }}
      // Restored data is shown instantly (useful offline) but always refreshed from the server right away.
      onSuccess={() => { void queryClient.invalidateQueries(); }}>
      <BrowserRouter>
        <App queryClient={queryClient} />
      </BrowserRouter>
    </PersistQueryClientProvider>
  </StrictMode>,
);
