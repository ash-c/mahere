import { ChakraProvider } from '@chakra-ui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ErrorBoundary } from './observability/ErrorBoundary.js';
import { syncRecordingForRoute } from './observability/posthog.js';
import { createAppRouter } from './router.js';
import { system } from './theme.js';

export interface AppProps {
  history?: RouterHistory;
  queryClient?: QueryClient;
}

export const App = ({ history, queryClient }: AppProps) => {
  const [client] = useState(() => queryClient ?? new QueryClient());
  const [router] = useState(() => createAppRouter(history));

  useEffect(() => {
    syncRecordingForRoute(router.state.location.pathname);
    return router.subscribe('onResolved', (event) => {
      syncRecordingForRoute(event.toLocation.pathname);
    });
  }, [router]);

  return (
    <ChakraProvider value={system}>
      <QueryClientProvider client={client}>
        <ErrorBoundary>
          <RouterProvider router={router} />
        </ErrorBoundary>
      </QueryClientProvider>
    </ChakraProvider>
  );
};
