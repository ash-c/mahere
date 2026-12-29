import type { InvalidateQueryFilters, QueryClient, QueryKey } from '@tanstack/react-query';

export const invalidateKeys = async (
  queryClient: QueryClient,
  keys: readonly QueryKey[],
  filters: Omit<InvalidateQueryFilters, 'queryKey'> = {},
): Promise<void> => {
  await Promise.all(
    keys.map((queryKey) => queryClient.invalidateQueries({ queryKey, ...filters })),
  );
};
