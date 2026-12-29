import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  statusListResponseSchema,
  statusSchema,
  type CreateStatusInput,
  type Status,
  type UpdateStatusInput,
} from '../../shared/statuses.js';
import { apiFetch } from './client.js';
import { invalidateKeys } from './invalidate.js';
import { projectPath } from './projects.js';
import { queryKeys } from './queryKeys.js';

export interface UpdateStatusVariables {
  status: string;
  input: UpdateStatusInput;
}

export interface DeleteStatusVariables {
  status: string;
  reassignTo: string;
}

const statusesPath = (project: string): string => `${projectPath(project)}/statuses`;

const statusPath = (project: string, status: string): string =>
  `${statusesPath(project)}/${encodeURIComponent(status)}`;

export const fetchProjectStatuses = async (project: string): Promise<Status[]> => {
  const { statuses } = await apiFetch(statusesPath(project), { schema: statusListResponseSchema });
  return statuses;
};

export const useProjectStatuses = (project: string) =>
  useQuery({
    queryKey: queryKeys.projectStatuses(project),
    queryFn: () => fetchProjectStatuses(project),
  });

const useProjectStatusWrite = <TVariables, TData>(
  project: string,
  mutationFn: (variables: TVariables) => Promise<TData>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    // The first write copies the template, which sets statusesCustomizedAt and remaps status IDs.
    onSuccess: () =>
      invalidateKeys(queryClient, [
        queryKeys.projectStatuses(project),
        queryKeys.project(project),
        queryKeys.allProjects(),
        queryKeys.items(project),
        queryKeys.allItemDetails(),
      ]),
  });
};

export const useCreateProjectStatus = (project: string) =>
  useProjectStatusWrite(project, (input: CreateStatusInput) =>
    apiFetch(statusesPath(project), { method: 'POST', body: input, schema: statusSchema }),
  );

export const useUpdateProjectStatus = (project: string) =>
  useProjectStatusWrite(project, ({ status, input }: UpdateStatusVariables) =>
    apiFetch(statusPath(project, status), { method: 'PATCH', body: input, schema: statusSchema }),
  );

export const useReorderProjectStatuses = (project: string) =>
  useProjectStatusWrite(project, (statuses: string[]) =>
    apiFetch(`${statusesPath(project)}/reorder`, {
      method: 'POST',
      body: { statuses },
      schema: statusListResponseSchema,
    }),
  );

export const useDeleteProjectStatus = (project: string) =>
  useProjectStatusWrite(project, ({ status, reassignTo }: DeleteStatusVariables) =>
    apiFetch(statusPath(project, status), { method: 'DELETE', query: { reassignTo } }),
  );
