import { ChakraProvider } from '@chakra-ui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { useState } from 'react';
import { createAppRouter } from './router.js';
import { system } from './theme.js';

export interface AppProps {
  history?: RouterHistory;
  queryClient?: QueryClient;
}

export const App = ({ history, queryClient }: AppProps) => {
  const [client] = useState(() => queryClient ?? new QueryClient());
  const [router] = useState(() => createAppRouter(history));

  return (
    <ChakraProvider value={system}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ChakraProvider>
  );
};
