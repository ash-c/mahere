import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  statusListResponseSchema,
  statusSchema,
  type CreateStatusInput,
  type Status,
} from '../../shared/statuses.js';
import { apiFetch } from './client.js';
import { invalidateKeys } from './invalidate.js';
import { queryKeys } from './queryKeys.js';
import type { DeleteStatusVariables, UpdateStatusVariables } from './statuses.js';

const TEMPLATE_PATH = '/api/app/status-template';

const templateStatusPath = (status: string): string =>
  `${TEMPLATE_PATH}/${encodeURIComponent(status)}`;

export const fetchStatusTemplate = async (): Promise<Status[]> => {
  const { statuses } = await apiFetch(TEMPLATE_PATH, { schema: statusListResponseSchema });
  return statuses;
};

export const useStatusTemplate = () =>
  useQuery({ queryKey: queryKeys.statusTemplate(), queryFn: fetchStatusTemplate });

const useTemplateWrite = <TVariables, TData>(
  mutationFn: (variables: TVariables) => Promise<TData>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    // Projects without customised statuses inherit the template, so any of them may change.
    onSuccess: () =>
      invalidateKeys(queryClient, [
        queryKeys.statusTemplate(),
        queryKeys.allProjectStatuses(),
        queryKeys.allItems(),
        queryKeys.allItemDetails(),
      ]),
  });
};

export const useCreateTemplateStatus = () =>
  useTemplateWrite((input: CreateStatusInput) =>
    apiFetch(TEMPLATE_PATH, { method: 'POST', body: input, schema: statusSchema }),
  );

export const useUpdateTemplateStatus = () =>
  useTemplateWrite(({ status, input }: UpdateStatusVariables) =>
    apiFetch(templateStatusPath(status), { method: 'PATCH', body: input, schema: statusSchema }),
  );

export const useReorderTemplateStatuses = () =>
  useTemplateWrite((statuses: string[]) =>
    apiFetch(`${TEMPLATE_PATH}/reorder`, {
      method: 'POST',
      body: { statuses },
      schema: statusListResponseSchema,
    }),
  );

export const useDeleteTemplateStatus = () =>
  useTemplateWrite(({ status, reassignTo }: DeleteStatusVariables) =>
    apiFetch(templateStatusPath(status), { method: 'DELETE', query: { reassignTo } }),
  );
