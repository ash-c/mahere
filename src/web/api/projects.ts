import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  projectListResponseSchema,
  projectSchema,
  type CreateProjectInput,
  type Project,
  type UpdateProjectInput,
} from '../../shared/projects.js';
import { apiFetch } from './client.js';
import { invalidateKeys } from './invalidate.js';
import { queryKeys, type ProjectsFilter } from './queryKeys.js';

export const projectPath = (key: string): string => `/api/v1/projects/${encodeURIComponent(key)}`;

export const fetchProjects = async (filter: ProjectsFilter): Promise<Project[]> => {
  const { projects } = await apiFetch('/api/v1/projects', {
    query: { archived: filter },
    schema: projectListResponseSchema,
  });
  return projects;
};

export const fetchProject = (key: string) => apiFetch(projectPath(key), { schema: projectSchema });

export const useProjects = (filter: ProjectsFilter = 'active', options?: { enabled?: boolean }) =>
  useQuery({
    queryKey: queryKeys.projects(filter),
    queryFn: () => fetchProjects(filter),
    enabled: options?.enabled,
  });

export const useProject = (key: string) =>
  useQuery({ queryKey: queryKeys.project(key), queryFn: () => fetchProject(key) });

export const useCreateProject = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      apiFetch('/api/v1/projects', { method: 'POST', body: input, schema: projectSchema }),
    onSuccess: () => invalidateKeys(queryClient, [queryKeys.allProjects()]),
  });
};

const useProjectWrite = <TVariables>(mutationFn: (variables: TVariables) => Promise<Project>) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (project) =>
      invalidateKeys(queryClient, [queryKeys.allProjects(), queryKeys.project(project.key)]),
  });
};

export const useUpdateProject = () =>
  useProjectWrite(({ project, input }: { project: string; input: UpdateProjectInput }) =>
    apiFetch(projectPath(project), { method: 'PATCH', body: input, schema: projectSchema }),
  );

export const useArchiveProject = () =>
  useProjectWrite((project: string) =>
    apiFetch(`${projectPath(project)}/archive`, { method: 'POST', schema: projectSchema }),
  );

export const useUnarchiveProject = () =>
  useProjectWrite((project: string) =>
    apiFetch(`${projectPath(project)}/unarchive`, { method: 'POST', schema: projectSchema }),
  );

export const useDeleteProject = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (project: string) => apiFetch(projectPath(project), { method: 'DELETE' }),
    onSuccess: async (_data, project) => {
      // Mark the deleted project's queries stale without refetching them into 404s.
      await invalidateKeys(
        queryClient,
        [
          queryKeys.project(project),
          queryKeys.projectStatuses(project),
          queryKeys.items(project),
          queryKeys.allItemDetails(),
        ],
        { refetchType: 'none' },
      );
      await invalidateKeys(queryClient, [queryKeys.allProjects()]);
    },
  });
};
