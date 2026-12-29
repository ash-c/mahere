import { QueryClientProvider, type UseMutationResult } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Item } from '../../shared/items.js';
import type { Project } from '../../shared/projects.js';
import {
  createStatus,
  createTestQueryClient,
  jsonResponse,
  stubFetch,
  type FakeHandler,
} from '../testing/api.js';
import {
  useCreateItem,
  useDeleteItem,
  useItem,
  useItems,
  useMoveItem,
  useUpdateItem,
} from './items.js';
import {
  useArchiveProject,
  useCreateProject,
  useDeleteProject,
  useProject,
  useProjects,
  useUnarchiveProject,
  useUpdateProject,
} from './projects.js';
import {
  useCreateTemplateStatus,
  useDeleteTemplateStatus,
  useReorderTemplateStatuses,
  useStatusTemplate,
  useUpdateTemplateStatus,
} from './status-template.js';
import {
  useCreateProjectStatus,
  useDeleteProjectStatus,
  useProjectStatuses,
  useReorderProjectStatuses,
  useUpdateProjectStatus,
} from './statuses.js';

const DATE = '2026-12-29T00:00:00.000Z';

const project: Project = {
  id: 'project-1',
  key: 'MAH',
  name: 'Mahere',
  description: '',
  archivedAt: null,
  lockedAt: null,
  statusesCustomizedAt: null,
  createdAt: DATE,
  updatedAt: DATE,
};

const status = createStatus({ key: 'todo', name: 'To do' });

const item: Item = {
  id: 'item-1',
  ref: 'MAH-1',
  projectId: project.id,
  number: 1,
  title: 'First',
  description: '',
  status: { id: status.id, key: status.key, name: status.name, category: status.category },
  priority: 0,
  rank: 'a0',
  dueOn: null,
  completedAt: null,
  createdAt: DATE,
  updatedAt: DATE,
};

const setup = (route: string, handler: FakeHandler) => {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { requests } = stubFetch({ [route]: handler });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { invalidate, requests, wrapper };
};

const noContent = () => new Response(null, { status: 204 });

describe('query hooks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      'useProjects',
      () => useProjects(),
      '/api/v1/projects?archived=active',
      { projects: [project] },
      [project],
    ],
    [
      'useProjects(all)',
      () => useProjects('all'),
      '/api/v1/projects?archived=all',
      { projects: [] },
      [],
    ],
    ['useProject', () => useProject('MAH'), '/api/v1/projects/MAH', project, project],
    [
      'useProjectStatuses',
      () => useProjectStatuses('MAH'),
      '/api/v1/projects/MAH/statuses',
      { statuses: [status] },
      [status],
    ],
    ['useItems', () => useItems('MAH'), '/api/v1/projects/MAH/items', { items: [item] }, [item]],
    ['useItem', () => useItem('MAH-1'), '/api/v1/items/MAH-1', item, item],
    [
      'useStatusTemplate',
      () => useStatusTemplate(),
      '/api/app/status-template',
      { statuses: [status] },
      [status],
    ],
  ])(
    '%s requests its URL and unwraps the response',
    async (_name, useHook, url, response, data) => {
      const { requests, wrapper } = setup(`GET ${url.split('?')[0] ?? ''}`, () =>
        jsonResponse(response),
      );
      const { result } = renderHook<{ data: unknown }, unknown>(useHook, { wrapper });

      await waitFor(() => {
        expect(result.current.data).toEqual(data);
      });
      expect(requests).toEqual([{ method: 'GET', url }]);
    },
  );
});

interface MutationCase {
  name: string;
  useCase: () => { mutateAsync: () => Promise<unknown> };
  request: { method: string; url: string; body?: unknown };
  response: FakeHandler;
  keys: unknown[][];
}

const withVariables = <TData, TVariables>(
  mutation: UseMutationResult<TData, Error, TVariables>,
  variables: TVariables,
) => ({ mutateAsync: () => mutation.mutateAsync(variables) });

const projectWriteKeys = [
  ['app', 'projects'],
  ['app', 'project', 'MAH'],
];
const itemWriteKeys = [
  ['app', 'items', 'MAH'],
  ['app', 'item', 'MAH-1'],
  ['app', 'item', 'item-1'],
];
const projectStatusKeys = [
  ['app', 'project-statuses', 'MAH'],
  ['app', 'project', 'MAH'],
  ['app', 'projects'],
  ['app', 'items', 'MAH'],
  ['app', 'item'],
];
const templateKeys = [
  ['app', 'status-template'],
  ['app', 'project-statuses'],
  ['app', 'items'],
  ['app', 'item'],
];

const newStatus = { key: 'review', name: 'Review', category: 'started' } as const;

const statusCases = (
  prefix: string,
  base: string,
  keys: unknown[][],
  hooks: {
    useCreate: typeof useCreateTemplateStatus;
    useUpdate: typeof useUpdateTemplateStatus;
    useReorder: typeof useReorderTemplateStatuses;
    useDelete: typeof useDeleteTemplateStatus;
  },
): MutationCase[] => [
  {
    name: `${prefix} create`,
    useCase: () => withVariables(hooks.useCreate(), newStatus),
    request: { method: 'POST', url: base, body: newStatus },
    response: () => jsonResponse(status, 201),
    keys,
  },
  {
    name: `${prefix} update`,
    useCase: () => withVariables(hooks.useUpdate(), { status: 'todo', input: { name: 'Next' } }),
    request: { method: 'PATCH', url: `${base}/todo`, body: { name: 'Next' } },
    response: () => jsonResponse(status),
    keys,
  },
  {
    name: `${prefix} reorder`,
    useCase: () => withVariables(hooks.useReorder(), ['done', 'todo']),
    request: { method: 'POST', url: `${base}/reorder`, body: { statuses: ['done', 'todo'] } },
    response: () => jsonResponse({ statuses: [status] }),
    keys,
  },
  {
    name: `${prefix} delete`,
    useCase: () => withVariables(hooks.useDelete(), { status: 'todo', reassignTo: 'done' }),
    request: { method: 'DELETE', url: `${base}/todo?reassignTo=done` },
    response: noContent,
    keys,
  },
];

const mutationCases: MutationCase[] = [
  {
    name: 'useCreateProject',
    useCase: () => withVariables(useCreateProject(), { key: 'MAH', name: 'Mahere' }),
    request: { method: 'POST', url: '/api/v1/projects', body: { key: 'MAH', name: 'Mahere' } },
    response: () => jsonResponse(project, 201),
    keys: [['app', 'projects']],
  },
  {
    name: 'useUpdateProject',
    useCase: () => withVariables(useUpdateProject(), { project: 'MAH', input: { name: 'New' } }),
    request: { method: 'PATCH', url: '/api/v1/projects/MAH', body: { name: 'New' } },
    response: () => jsonResponse(project),
    keys: projectWriteKeys,
  },
  {
    name: 'useArchiveProject',
    useCase: () => withVariables(useArchiveProject(), 'MAH'),
    request: { method: 'POST', url: '/api/v1/projects/MAH/archive' },
    response: () => jsonResponse(project),
    keys: projectWriteKeys,
  },
  {
    name: 'useUnarchiveProject',
    useCase: () => withVariables(useUnarchiveProject(), 'MAH'),
    request: { method: 'POST', url: '/api/v1/projects/MAH/unarchive' },
    response: () => jsonResponse(project),
    keys: projectWriteKeys,
  },
  {
    name: 'useDeleteProject',
    useCase: () => withVariables(useDeleteProject(), 'MAH'),
    request: { method: 'DELETE', url: '/api/v1/projects/MAH' },
    response: noContent,
    keys: [
      ['app', 'project', 'MAH'],
      ['app', 'project-statuses', 'MAH'],
      ['app', 'items', 'MAH'],
      ['app', 'item'],
      ['app', 'projects'],
    ],
  },
  {
    name: 'useCreateItem',
    useCase: () => withVariables(useCreateItem('MAH'), { title: 'First', statusKey: 'todo' }),
    request: {
      method: 'POST',
      url: '/api/v1/projects/MAH/items',
      body: { title: 'First', statusKey: 'todo' },
    },
    response: () => jsonResponse(item, 201),
    keys: [['app', 'items', 'MAH']],
  },
  {
    name: 'useUpdateItem',
    useCase: () => withVariables(useUpdateItem('MAH'), { item: 'MAH-1', input: { priority: 2 } }),
    request: { method: 'PATCH', url: '/api/v1/items/MAH-1', body: { priority: 2 } },
    response: () => jsonResponse(item),
    keys: itemWriteKeys,
  },
  {
    name: 'useMoveItem',
    useCase: () =>
      withVariables(useMoveItem('MAH'), {
        item: 'MAH-1',
        input: { statusKey: 'done', afterItemId: 'above', beforeItemId: 'below' },
      }),
    request: {
      method: 'POST',
      url: '/api/v1/items/MAH-1/move',
      body: { statusKey: 'done', afterItemId: 'above', beforeItemId: 'below' },
    },
    response: () => jsonResponse(item),
    keys: itemWriteKeys,
  },
  {
    name: 'useDeleteItem',
    useCase: () => withVariables(useDeleteItem('MAH'), 'MAH-1'),
    request: { method: 'DELETE', url: '/api/v1/items/MAH-1' },
    response: noContent,
    keys: [
      ['app', 'item', 'MAH-1'],
      ['app', 'items', 'MAH'],
    ],
  },
  ...statusCases('project status', '/api/v1/projects/MAH/statuses', projectStatusKeys, {
    useCreate: () => useCreateProjectStatus('MAH'),
    useUpdate: () => useUpdateProjectStatus('MAH'),
    useReorder: () => useReorderProjectStatuses('MAH'),
    useDelete: () => useDeleteProjectStatus('MAH'),
  }),
  ...statusCases('template status', '/api/app/status-template', templateKeys, {
    useCreate: useCreateTemplateStatus,
    useUpdate: useUpdateTemplateStatus,
    useReorder: useReorderTemplateStatuses,
    useDelete: useDeleteTemplateStatus,
  }),
];

describe('mutation hooks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(mutationCases)(
    '$name sends its request and invalidates affected keys',
    async ({ useCase, request, response, keys }) => {
      const { invalidate, requests, wrapper } = setup(
        `${request.method} ${request.url.split('?')[0] ?? ''}`,
        response,
      );
      const { result } = renderHook(useCase, { wrapper });

      await act(() => result.current.mutateAsync());

      expect(requests).toEqual([request]);
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(keys);
    },
  );

  it('does not invalidate anything when a write fails', async () => {
    const { invalidate, wrapper } = setup('POST /api/v1/projects', () =>
      jsonResponse({ error: { code: 'conflict', message: 'Key in use' } }, 409),
    );
    const { result } = renderHook(() => useCreateProject(), { wrapper });

    await act(() =>
      expect(result.current.mutateAsync({ key: 'MAH', name: 'x' })).rejects.toThrow('Key in use'),
    );
    expect(invalidate).not.toHaveBeenCalled();
  });
});
