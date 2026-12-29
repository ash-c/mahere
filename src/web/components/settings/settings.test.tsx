import { screen, waitFor, within } from '@testing-library/react';
import { posthog } from 'posthog-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_NAME_MAX_LENGTH } from '../../../shared/auth.js';
import type { Status } from '../../../shared/statuses.js';
import {
  createStatus,
  errorResponse,
  jsonResponse,
  renderApp,
  signedInHandlers,
  stubFetch,
} from '../../testing/api.js';

vi.mock('posthog-js', () => ({
  posthog: {
    identify: vi.fn(),
    opt_out_capturing: vi.fn(),
    opt_in_capturing: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}));

const TEMPLATE = '/api/app/status-template';

const templateHandlers = () => {
  let statuses: Status[] = [
    createStatus({ key: 'todo', name: 'To do', position: 0 }),
    createStatus({ key: 'done', name: 'Done', category: 'done', position: 1 }),
  ];
  return {
    [`GET ${TEMPLATE}`]: () => jsonResponse({ statuses }),
    [`POST ${TEMPLATE}`]: () => {
      const created = createStatus({ key: 'review', name: 'Review', position: 2 });
      statuses = [...statuses, created];
      return jsonResponse(created, 201);
    },
    [`PATCH ${TEMPLATE}/todo`]: () => {
      statuses = statuses.map((s) => (s.key === 'todo' ? { ...s, name: 'Next' } : s));
      return jsonResponse(statuses[0]);
    },
    [`POST ${TEMPLATE}/reorder`]: () =>
      errorResponse(403, { code: 'plan_required', message: 'Custom statuses need a Pro plan' }),
    [`DELETE ${TEMPLATE}/review`]: () => {
      statuses = statuses.filter((s) => s.key !== 'review');
      return new Response(null, { status: 204 });
    },
  };
};

describe('/app/settings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('toggles the Privacy switch', async () => {
    stubFetch({ ...signedInHandlers(), ...templateHandlers() });
    const { user } = renderApp('/app/settings');

    const analyticsSwitch = await screen.findByRole('checkbox', {
      name: /share anonymous error reports and usage analytics/i,
    });
    expect(analyticsSwitch).toBeChecked();

    await user.click(analyticsSwitch);
    expect(analyticsSwitch).not.toBeChecked();
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);

    await user.click(analyticsSwitch);
    expect(analyticsSwitch).toBeChecked();
    expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1);
  });

  it('prefills and saves the first name, then refreshes account and session data', async () => {
    const account = { name: 'Ash', plan: 'free' as const };
    const { writes } = stubFetch({
      ...signedInHandlers(account),
      ...templateHandlers(),
      'POST /api/auth/update-user': () => {
        account.name = 'Aroha';
        return jsonResponse({ status: true });
      },
    });
    const { queryClient, user } = renderApp('/app/settings');
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const input = await screen.findByLabelText('First name');
    expect(input).toHaveValue('Ash');
    expect(input).toHaveAttribute('maxlength', String(FIRST_NAME_MAX_LENGTH));
    expect(input).toHaveAttribute('autocomplete', 'given-name');

    await user.clear(input);
    await user.type(input, ' Aroha ');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByText('Name saved.')).toBeInTheDocument();
    expect(input).toHaveValue('Aroha');
    expect(writes()).toEqual([
      { method: 'POST', url: '/api/auth/update-user', body: { name: ' Aroha ' } },
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['app', 'me'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['auth', 'session'] });
    expect(queryClient.getQueryData(['app', 'me'])).toMatchObject({ user: { name: 'Aroha' } });

    await user.type(input, 'x');
    expect(screen.queryByText('Name saved.')).not.toBeInTheDocument();
  });

  it('shows an empty field for unnamed accounts and the first_name_required message', async () => {
    let attempts = 0;
    stubFetch({
      ...signedInHandlers({ name: '', plan: 'free' }),
      ...templateHandlers(),
      'POST /api/auth/update-user': () => {
        attempts += 1;
        return attempts === 1
          ? jsonResponse(
              { code: 'first_name_required', message: 'Please enter your first name.' },
              400,
            )
          : jsonResponse({}, 429);
      },
    });
    const { user } = renderApp('/app/settings');

    expect(await screen.findByLabelText('First name')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Please enter your first name.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText(/too many requests/i)).toBeInTheDocument();
  });

  it('creates, edits, and deletes template statuses on Pro, and surfaces server errors', async () => {
    const { writes } = stubFetch({
      ...signedInHandlers({ name: 'Ash', plan: 'pro' }),
      ...templateHandlers(),
    });
    const { user } = renderApp('/app/settings');

    const form = within(await screen.findByRole('form', { name: 'Add status' }));
    await waitFor(() => {
      expect(form.getByLabelText('Key')).toBeEnabled();
    });
    expect(screen.queryByText('Custom statuses require Pro')).not.toBeInTheDocument();
    await user.type(form.getByLabelText('Key'), 'review');
    await user.type(form.getByLabelText('Name'), 'Review');
    await user.click(form.getByRole('button', { name: 'Add status' }));

    await user.click(await screen.findByRole('button', { name: 'Edit To do' }));
    const editForm = within(screen.getByRole('form', { name: 'Edit To do' }));
    await user.clear(editForm.getByLabelText('Name'));
    await user.type(editForm.getByLabelText('Name'), 'Next');
    await user.click(editForm.getByRole('button', { name: 'Save' }));

    await user.click(await screen.findByRole('button', { name: 'Move Next down' }));
    expect(await screen.findByText('Custom statuses need a Pro plan')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Delete Review' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.selectOptions(dialog.getByLabelText('Move items to'), 'todo');
    await user.click(dialog.getByRole('button', { name: 'Delete status' }));
    await waitFor(() => {
      expect(screen.queryByText('Review')).not.toBeInTheDocument();
    });

    expect(writes()).toEqual([
      {
        method: 'POST',
        url: TEMPLATE,
        body: { key: 'review', name: 'Review', category: 'unstarted' },
      },
      { method: 'PATCH', url: `${TEMPLATE}/todo`, body: { name: 'Next' } },
      {
        method: 'POST',
        url: `${TEMPLATE}/reorder`,
        body: { statuses: ['done', 'todo', 'review'] },
      },
      { method: 'DELETE', url: `${TEMPLATE}/review?reassignTo=todo` },
    ]);
  });

  it('disables template writes on Free with the reason', async () => {
    stubFetch({ ...signedInHandlers(), ...templateHandlers() });
    renderApp('/app/settings');

    expect(await screen.findByText('Custom statuses require Pro')).toBeInTheDocument();
    const section = within(screen.getByRole('region', { name: 'Account status template' }));
    for (const button of section.getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
  });

  it('shows load errors for the account and the template', async () => {
    stubFetch({
      ...signedInHandlers(),
      'GET /api/app/me': () => errorResponse(500, { code: 'internal_error', message: 'Oops' }),
    });
    renderApp('/app/settings');

    expect(await screen.findByText('Unable to load your profile.')).toBeInTheDocument();
    expect(await screen.findByText('Unable to load statuses.')).toBeInTheDocument();
  });
});
