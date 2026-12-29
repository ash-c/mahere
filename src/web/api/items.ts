import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  itemListResponseSchema,
  itemSchema,
  type CreateItemInput,
  type Item,
  type MoveItemInput,
  type UpdateItemInput,
} from '../../shared/items.js';
import { apiFetch } from './client.js';
import { invalidateKeys } from './invalidate.js';
import { projectPath } from './projects.js';
import { queryKeys } from './queryKeys.js';

const itemPath = (item: string): string => `/api/v1/items/${encodeURIComponent(item)}`;

export const fetchItems = async (project: string): Promise<Item[]> => {
  const { items } = await apiFetch(`${projectPath(project)}/items`, {
    schema: itemListResponseSchema,
  });
  return items;
};

export const fetchItem = (item: string) => apiFetch(itemPath(item), { schema: itemSchema });

export const useItems = (project: string) =>
  useQuery({ queryKey: queryKeys.items(project), queryFn: () => fetchItems(project) });

export const useItem = (item: string) =>
  useQuery({ queryKey: queryKeys.item(item), queryFn: () => fetchItem(item) });

export const useCreateItem = (project: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateItemInput) =>
      apiFetch(`${projectPath(project)}/items`, {
        method: 'POST',
        body: input,
        schema: itemSchema,
      }),
    onSuccess: () => invalidateKeys(queryClient, [queryKeys.items(project)]),
  });
};

const useItemWrite = <TVariables>(
  project: string,
  mutationFn: (variables: TVariables) => Promise<Item>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    // Items are addressable by ref or UUID, so a detail query may be cached under either.
    onSuccess: (item) =>
      invalidateKeys(queryClient, [
        queryKeys.items(project),
        queryKeys.item(item.ref),
        queryKeys.item(item.id),
      ]),
  });
};

export const useUpdateItem = (project: string) =>
  useItemWrite(project, ({ item, input }: { item: string; input: UpdateItemInput }) =>
    apiFetch(itemPath(item), { method: 'PATCH', body: input, schema: itemSchema }),
  );

export const useMoveItem = (project: string) =>
  useItemWrite(project, ({ item, input }: { item: string; input: MoveItemInput }) =>
    apiFetch(`${itemPath(item)}/move`, { method: 'POST', body: input, schema: itemSchema }),
  );

export const useDeleteItem = (project: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (item: string) => apiFetch(itemPath(item), { method: 'DELETE' }),
    onSuccess: async (_data, item) => {
      // Mark the deleted item stale without refetching it into a 404.
      await invalidateKeys(queryClient, [queryKeys.item(item)], { refetchType: 'none' });
      await invalidateKeys(queryClient, [queryKeys.items(project)]);
    },
  });
};
