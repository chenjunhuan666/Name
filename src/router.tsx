import { createHashRouter } from 'react-router-dom';
import { App } from './App';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { RouteHydrateFallback } from './components/RouteHydrateFallback';
import { withChunkRecovery } from './core/runtime/chunkRecovery';
import { HomePage } from './pages/Home';

export const router = createHashRouter([
  {
    path: '/',
    element: <App />,
    errorElement: <RouteErrorBoundary />,
    hydrateFallbackElement: <RouteHydrateFallback />,
    children: [
      { index: true, element: <HomePage /> },
      ...(import.meta.env.DEV ? [{
        path: 'dev/quality',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/Quality')).QualityPage,
        })),
      }] : []),
      {
        path: 'analysis',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/Analysis')).AnalysisPage,
        })),
      },
      {
        path: 'ziwei',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/Ziwei')).ZiweiPage,
        })),
      },
      {
        path: 'names',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/Names')).NamesPage,
        })),
      },
      {
        path: 'names/:nameId',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/NameDetail')).NameDetailPage,
        })),
      },
      {
        path: 'records',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/Records')).RecordsPage,
        })),
      },
      {
        path: '*',
        lazy: withChunkRecovery(async () => ({
          Component: (await import('./pages/NotFound')).NotFoundPage,
        })),
      },
    ],
  },
]);
