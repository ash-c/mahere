import type { ListProjectsQuery } from '../../shared/projects.js';

export type ProjectsFilter = ListProjectsQuery['archived'];

// Everything under `app` is account data, so sign-out can drop it with one prefix.
export const queryKeys = {
  account: () => ['app'] as const,
  me: () => ['app', 'me'] as const,
  session: () => ['auth', 'session'] as const,
  allProjects: () => ['app', 'projects'] as const,
  projects: (filter: ProjectsFilter) => ['app', 'projects', filter] as const,
  project: (key: string) => ['app', 'project', key] as const,
  allProjectStatuses: () => ['app', 'project-statuses'] as const,
  projectStatuses: (key: string) => ['app', 'project-statuses', key] as const,
  allItems: () => ['app', 'items'] as const,
  items: (key: string) => ['app', 'items', key] as const,
  allItemDetails: () => ['app', 'item'] as const,
  item: (ref: string) => ['app', 'item', ref] as const,
  statusTemplate: () => ['app', 'status-template'] as const,
};
