import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../../shared/projects.js';
import {
  createProject,
  errorResponse,
  jsonResponse,
  renderApp,
  signedInHandlers,
  stubFetch,
  type FakeHandler,
} from '../../testing/api.js';

vi.mock('posthog-js', () => ({
  posthog: {
    identify: vi.fn(),
    reset: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}));

const DATE = '2026-12-20T00:00:00.000Z';

const projectListHandler =
  (projects: Project[]): FakeHandler =>
  (request) => {
    const archived =
      new URL(request.url, 'http://localhost').searchParams.get('archived') ?? 'active';
    const filtered =
      archived === 'all'
        ? projects
        : archived === 'archived'
          ? projects.filter((project) => project.archivedAt !== null)
          : projects.filter((project) => project.archivedAt === null);
    return jsonResponse({ projects: filtered });
  };

describe('Projects dashboard (/app)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('renders active and archived lists, badges, board links, and Free usage copy from archived=all', async () => {
    const active = createProject({
      key: 'APP',
      name: 'Main App',
      description: 'Core web app and API tasks.',
    });
    const archived = createProject({
      key: 'OLD',
      name: 'Legacy Tool',
      description: 'Archived work.',
      archivedAt: DATE,
    });

    stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'free' }),
      'GET /api/v1/projects': projectListHandler([active, archived]),
    });

    const { user } = renderApp('/app');

    expect(
      await screen.findByText('2 of 3 projects used (archived projects count)'),
    ).toBeInTheDocument();

    const activeCard = within(await screen.findByRole('article', { name: 'Main App' }));
    expect(activeCard.getByText('APP')).toBeInTheDocument();
    expect(activeCard.getByText('Core web app and API tasks.')).toBeInTheDocument();
    expect(activeCard.getByRole('link', { name: 'Open board: Main App' })).toHaveAttribute(
      'href',
      '/app/projects/APP',
    );
    expect(activeCard.queryByText('Archived')).not.toBeInTheDocument();
    expect(activeCard.queryByText('Locked')).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Legacy Tool' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Archived' }));

    const archivedCard = within(await screen.findByRole('article', { name: 'Legacy Tool' }));
    expect(archivedCard.getByText('OLD')).toBeInTheDocument();
    expect(archivedCard.getByText('Archived')).toBeInTheDocument();
    expect(archivedCard.getByRole('button', { name: 'Unarchive Legacy Tool' })).toBeEnabled();
    expect(screen.queryByRole('article', { name: 'Main App' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Active' }));
    expect(await screen.findByRole('article', { name: 'Main App' })).toBeInTheDocument();
  });

  it('hides Free usage copy on Pro and shows empty states with a create button on Active', async () => {
    const { requests } = stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'pro' }),
      'GET /api/v1/projects': () => jsonResponse({ projects: [] }),
    });

    const { user } = renderApp('/app');

    expect(await screen.findByText('No active projects yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create project' })).toBeInTheDocument();
    expect(screen.queryByText(/of 3 projects used/i)).not.toBeInTheDocument();
    expect(requests.some((request) => request.url.includes('archived=all'))).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Archived' }));
    expect(await screen.findByText('No archived projects.')).toBeInTheDocument();
  });

  it('creates a project with auto-uppercased key, validates client-side, and handles 409 conflict and 403 plan_required', async () => {
    let projects: Project[] = [];
    let postAttempt = 0;

    const { writes } = stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'free' }),
      'GET /api/v1/projects': (request) => projectListHandler(projects)(request),
      'POST /api/v1/projects': (request) => {
        postAttempt += 1;
        if (postAttempt === 1) {
          return errorResponse(409, {
            code: 'conflict',
            message: 'A project with this key already exists',
          });
        }
        if (postAttempt === 2) {
          return errorResponse(403, {
            code: 'plan_required',
            message: 'Plan limit reached',
            entitlement: 'maxProjects',
          });
        }
        if (postAttempt === 3) {
          return errorResponse(400, {
            code: 'validation_error',
            message: 'Invalid request',
            issues: [{ path: 'name', message: 'Name is invalid' }],
          });
        }
        const body = request.body as { key: string; name: string; description: string };
        const created = createProject({
          key: body.key,
          name: body.name,
          description: body.description,
        });
        projects = [created];
        return jsonResponse(created, 201);
      },
    });

    const { history, user } = renderApp('/app');

    await user.click(await screen.findByRole('button', { name: 'New project' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Create project' }));

    // Client-side validation: invalid key + empty name
    await user.type(dialog.getByLabelText(/key/i), '1');
    await user.click(dialog.getByRole('button', { name: 'Create project' }));
    expect(
      await dialog.findByText(
        'Project key must be 2 to 10 uppercase letters or digits starting with a letter',
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole('alert')).toHaveTextContent('Name is required');
    expect(writes()).toHaveLength(0);

    // Fill valid fields with lowercase key -> auto-uppercased
    await user.clear(dialog.getByLabelText(/key/i));
    await user.type(dialog.getByLabelText(/key/i), 'mah');
    expect(dialog.getByLabelText(/key/i)).toHaveValue('MAH');
    await user.type(dialog.getByLabelText(/name/i), 'Mahere');
    await user.type(dialog.getByLabelText(/description/i), 'Solo dev tracker');

    // Attempt 1: 409 conflict inline on key field
    await user.click(dialog.getByRole('button', { name: 'Create project' }));
    expect(await dialog.findByText('A project with this key already exists')).toBeInTheDocument();

    // Attempt 2: 403 plan_required (maxProjects)
    await user.click(dialog.getByRole('button', { name: 'Create project' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      /archived projects count toward this limit/i,
    );

    // Attempt 3: 400 validation_error issues
    await user.click(dialog.getByRole('button', { name: 'Create project' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Name is invalid');

    // Attempt 4: success -> stays on /app and refreshes list
    await user.click(dialog.getByRole('button', { name: 'Create project' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Create project' })).toHaveAttribute(
        'data-state',
        'closed',
      );
    });

    expect(history.location.pathname).toBe('/app');
    expect(await screen.findByRole('article', { name: 'Mahere' })).toBeInTheDocument();
    expect(writes().at(-1)).toEqual({
      method: 'POST',
      url: '/api/v1/projects',
      body: { key: 'MAH', name: 'Mahere', description: 'Solo dev tracker' },
    });
  });

  it('edits, archives, unarchives, and deletes a project with exact request payloads', async () => {
    let project = createProject({
      key: 'APP',
      name: 'Main App',
      description: 'Initial description',
    });
    let deleted = false;
    let patchFailOnce = true;
    let archiveFailOnce = true;
    let deleteFailOnce = true;

    const { writes } = stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'pro' }),
      'GET /api/v1/projects': (request) => projectListHandler(deleted ? [] : [project])(request),
      'PATCH /api/v1/projects/APP': (request) => {
        if (patchFailOnce) {
          patchFailOnce = false;
          return errorResponse(403, { code: 'project_locked', message: 'Project is locked' });
        }
        const body = request.body as { name: string; description: string };
        project = { ...project, ...body };
        return jsonResponse(project);
      },
      'POST /api/v1/projects/APP/archive': () => {
        if (archiveFailOnce) {
          archiveFailOnce = false;
          return errorResponse(403, { code: 'project_locked', message: 'Project is locked' });
        }
        project = { ...project, archivedAt: DATE };
        return jsonResponse(project);
      },
      'POST /api/v1/projects/APP/unarchive': () => {
        project = { ...project, archivedAt: null };
        return jsonResponse(project);
      },
      'DELETE /api/v1/projects/APP': () => {
        if (deleteFailOnce) {
          deleteFailOnce = false;
          return errorResponse(500, { code: 'internal_error', message: 'Delete failed' });
        }
        deleted = true;
        return new Response(null, { status: 204 });
      },
    });

    const { user } = renderApp('/app');

    // Edit project (cancel resets, client validation, server error, then success)
    await user.click(await screen.findByRole('button', { name: 'Edit Main App' }));
    const initialEditDialog = within(await screen.findByRole('dialog', { name: 'Edit APP' }));
    await user.click(initialEditDialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Edit APP' })).toHaveAttribute(
        'data-state',
        'closed',
      );
    });

    await user.click(screen.getByRole('button', { name: 'Edit Main App' }));
    const editDialog = within(await screen.findByRole('dialog', { name: 'Edit APP' }));
    await user.clear(editDialog.getByLabelText(/name/i));
    await user.click(editDialog.getByRole('button', { name: 'Save changes' }));
    expect(await editDialog.findByRole('alert')).toHaveTextContent('Name is required');

    await user.type(editDialog.getByLabelText(/name/i), 'Renamed App');
    await user.clear(editDialog.getByLabelText(/description/i));
    await user.type(editDialog.getByLabelText(/description/i), 'Updated description');

    await user.click(editDialog.getByRole('button', { name: 'Save changes' }));
    expect(await editDialog.findByRole('alert')).toHaveTextContent('Project is locked');

    await user.click(editDialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Edit APP' })).toHaveAttribute(
        'data-state',
        'closed',
      );
    });
    expect(await screen.findByRole('article', { name: 'Renamed App' })).toBeInTheDocument();

    // Archive project (error surfaced inline, then success)
    await user.click(screen.getByRole('button', { name: 'Archive Renamed App' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Project is locked');

    await user.click(screen.getByRole('button', { name: 'Archive Renamed App' }));
    expect(await screen.findByText('No active projects yet.')).toBeInTheDocument();

    // Unarchive project from Archived tab
    await user.click(screen.getByRole('button', { name: 'Archived' }));
    await user.click(await screen.findByRole('button', { name: 'Unarchive Renamed App' }));
    expect(await screen.findByText('No archived projects.')).toBeInTheDocument();

    // Delete project from Active tab (requires typing the key)
    await user.click(screen.getByRole('button', { name: 'Active' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Renamed App' }));
    const deleteDialog = within(
      await screen.findByRole('alertdialog', { name: 'Delete Renamed App?' }),
    );
    const confirmButton = deleteDialog.getByRole('button', { name: 'Delete project' });
    expect(confirmButton).toBeDisabled();

    await user.type(deleteDialog.getByLabelText(/type APP to confirm/i), 'WRONG{Enter}');
    expect(confirmButton).toBeDisabled();

    await user.clear(deleteDialog.getByLabelText(/type APP to confirm/i));
    await user.type(deleteDialog.getByLabelText(/type APP to confirm/i), 'APP');
    expect(confirmButton).toBeEnabled();

    await user.click(confirmButton);
    expect(await deleteDialog.findByRole('alert')).toHaveTextContent('Delete failed');

    await user.click(confirmButton);
    expect(await screen.findByText('No active projects yet.')).toBeInTheDocument();
    expect(
      screen.queryByRole('alertdialog', { name: 'Delete Renamed App?' }),
    ).not.toBeInTheDocument();

    expect(writes()).toEqual([
      {
        method: 'PATCH',
        url: '/api/v1/projects/APP',
        body: { name: 'Renamed App', description: 'Updated description' },
      },
      {
        method: 'PATCH',
        url: '/api/v1/projects/APP',
        body: { name: 'Renamed App', description: 'Updated description' },
      },
      { method: 'POST', url: '/api/v1/projects/APP/archive' },
      { method: 'POST', url: '/api/v1/projects/APP/archive' },
      { method: 'POST', url: '/api/v1/projects/APP/unarchive' },
      { method: 'DELETE', url: '/api/v1/projects/APP' },
      { method: 'DELETE', url: '/api/v1/projects/APP' },
    ]);
  });

  it('disables edit and archive on locked projects while keeping delete enabled', async () => {
    let lockedProjects = [
      createProject({
        key: 'LOCK',
        name: 'Overflow Project',
        description: 'Locked after downgrade.',
        lockedAt: DATE,
      }),
    ];

    const { writes } = stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'free' }),
      'GET /api/v1/projects': (request) => projectListHandler(lockedProjects)(request),
      'DELETE /api/v1/projects/LOCK': () => {
        lockedProjects = [];
        return new Response(null, { status: 204 });
      },
    });

    const { user } = renderApp('/app');

    const card = within(await screen.findByRole('article', { name: 'Overflow Project' }));
    expect(card.getByText('Locked')).toBeInTheDocument();
    expect(card.getByText(/locked \(read-only\)/i)).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Edit Overflow Project' })).toBeDisabled();
    expect(card.getByRole('button', { name: 'Archive Overflow Project' })).toBeDisabled();

    const deleteButton = card.getByRole('button', { name: 'Delete Overflow Project' });
    expect(deleteButton).toBeEnabled();

    await user.click(deleteButton);
    const deleteDialog = within(
      await screen.findByRole('alertdialog', { name: 'Delete Overflow Project?' }),
    );
    await user.type(deleteDialog.getByLabelText(/type LOCK to confirm/i), 'LOCK');
    await user.click(deleteDialog.getByRole('button', { name: 'Delete project' }));

    expect(await screen.findByText('No active projects yet.')).toBeInTheDocument();
    expect(writes()).toEqual([{ method: 'DELETE', url: '/api/v1/projects/LOCK' }]);
  });

  it('shows an error alert when loading projects fails', async () => {
    stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'pro' }),
      'GET /api/v1/projects': () =>
        errorResponse(500, { code: 'internal_error', message: 'Could not load projects' }),
    });

    renderApp('/app');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load projects');
  });
});
