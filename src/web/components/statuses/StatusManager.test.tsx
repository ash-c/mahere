import { ChakraProvider } from '@chakra-ui/react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client.js';
import { createStatus } from '../../testing/api.js';
import { system } from '../../theme.js';
import { StatusManager, type StatusManagerProps } from './StatusManager.js';

const statuses = [
  createStatus({ key: 'done', name: 'Done', category: 'done', position: 2 }),
  createStatus({ key: 'todo', name: 'To do', category: 'unstarted', position: 0 }),
  createStatus({ key: 'doing', name: 'Doing', category: 'started', position: 1 }),
];

const setup = (overrides: Partial<StatusManagerProps> = {}) => {
  const props: StatusManagerProps = {
    statuses,
    canEdit: true,
    onCreate: vi.fn(() => Promise.resolve()),
    onUpdate: vi.fn(() => Promise.resolve()),
    onReorder: vi.fn(() => Promise.resolve()),
    onDelete: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
  const ui = (next: StatusManagerProps) => (
    <ChakraProvider value={system}>
      <StatusManager {...next} />
    </ChakraProvider>
  );
  const { rerender } = render(ui(props));
  return {
    props,
    user: userEvent.setup(),
    update: (next: Partial<StatusManagerProps>) => rerender(ui({ ...props, ...next })),
  };
};

const invariantError = () =>
  new ApiError({
    status: 422,
    code: 'invalid_status_invariant',
    message: 'At least one done status is required',
  });

// jsdom never fires animationend, so a closed dialog stays mounted.
const expectDialogClosed = () => {
  expect(screen.getByRole('alertdialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
};

describe('StatusManager', () => {
  it('lists statuses by position with category badges', () => {
    setup();

    const rows = within(screen.getByRole('list', { name: 'Statuses' })).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('To doUnstarted');
    expect(rows[1]).toHaveTextContent('DoingStarted');
    expect(rows[2]).toHaveTextContent('DoneDone');
  });

  it('creates a status and resets the form', async () => {
    const { props, user } = setup();
    const form = within(screen.getByRole('form', { name: 'Add status' }));

    await user.type(form.getByLabelText('Key'), 'in_review');
    await user.type(form.getByLabelText('Name'), 'In review');
    await user.selectOptions(form.getByLabelText('Category'), 'started');
    await user.click(form.getByRole('button', { name: 'Add status' }));

    expect(props.onCreate).toHaveBeenCalledWith({
      key: 'in_review',
      name: 'In review',
      category: 'started',
    });
    await waitFor(() => {
      expect(form.getByLabelText('Key')).toHaveValue('');
    });
  });

  it('validates new statuses before calling onCreate', async () => {
    const { props, user } = setup();
    const form = within(screen.getByRole('form', { name: 'Add status' }));

    await user.type(form.getByLabelText('Key'), 'Not Valid');
    await user.click(form.getByRole('button', { name: 'Add status' }));

    const alert = form.getByRole('alert');
    expect(alert).toHaveTextContent('Status key must be 1 to 32 lowercase letters');
    expect(alert).toHaveTextContent('Name is required');
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('keeps the entered values and shows the error when create fails', async () => {
    const { user } = setup({
      onCreate: () =>
        Promise.reject(new ApiError({ status: 409, code: 'conflict', message: 'Key in use' })),
    });
    const form = within(screen.getByRole('form', { name: 'Add status' }));

    await user.type(form.getByLabelText('Key'), 'todo');
    await user.type(form.getByLabelText('Name'), 'Again');
    await user.click(form.getByRole('button', { name: 'Add status' }));

    expect(await form.findByRole('alert')).toHaveTextContent('Key in use');
    expect(form.getByLabelText('Key')).toHaveValue('todo');
  });

  it('renames and recategorises inline, then returns focus to the edit button', async () => {
    const { props, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Edit Doing' }));
    const form = within(screen.getByRole('form', { name: 'Edit Doing' }));
    const nameInput = form.getByLabelText('Name');
    expect(nameInput).toHaveFocus();
    await user.clear(nameInput);
    await user.click(form.getByRole('button', { name: 'Save' }));
    expect(form.getByRole('alert')).toHaveTextContent('Name is required');
    expect(props.onUpdate).not.toHaveBeenCalled();

    await user.type(nameInput, 'In progress');
    await user.selectOptions(form.getByLabelText('Category'), 'backlog');
    await user.click(form.getByRole('button', { name: 'Save' }));

    expect(props.onUpdate).toHaveBeenCalledWith('doing', {
      name: 'In progress',
      category: 'backlog',
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit Doing' })).toHaveFocus();
    });
  });

  it('skips the request when nothing changed, and discards edits on cancel', async () => {
    const { props, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Edit Doing' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'Edit Doing' }));
    await user.type(
      within(screen.getByRole('form', { name: 'Edit Doing' })).getByLabelText('Name'),
      'x',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('Doing')).toBeInTheDocument();
    expect(props.onUpdate).not.toHaveBeenCalled();
  });

  it('shows a 422 inline and keeps the edit form open', async () => {
    const { user } = setup({ onUpdate: () => Promise.reject(invariantError()) });

    await user.click(screen.getByRole('button', { name: 'Edit Done' }));
    const form = within(screen.getByRole('form', { name: 'Edit Done' }));
    await user.selectOptions(form.getByLabelText('Category'), 'started');
    await user.click(form.getByRole('button', { name: 'Save' }));

    expect(await form.findByRole('alert')).toHaveTextContent(
      'At least one done status is required',
    );
  });

  it('sends the full key order when moving up and down', async () => {
    const { props, user } = setup();

    expect(screen.getByRole('button', { name: 'Move To do up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Done down' })).toBeDisabled();

    screen.getByRole('button', { name: 'Move Doing up' }).focus();
    await user.keyboard('{Enter}');
    expect(props.onReorder).toHaveBeenLastCalledWith(['doing', 'todo', 'done']);

    await user.click(screen.getByRole('button', { name: 'Move Doing down' }));
    expect(props.onReorder).toHaveBeenLastCalledWith(['todo', 'done', 'doing']);
  });

  it('keeps focus on the moved row once the new order arrives', async () => {
    const { user, update } = setup();

    await user.click(screen.getByRole('button', { name: 'Move Doing up' }));
    screen.getByRole('button', { name: 'Move Doing up' }).blur();
    update({
      statuses: statuses.map((status) => ({
        ...status,
        position: { doing: 0, todo: 1, done: 2 }[status.key] ?? 0,
      })),
    });

    expect(screen.getByRole('button', { name: 'Move Doing down' })).toHaveFocus();
  });

  it('ignores further moves while a reorder is in flight', async () => {
    let finish = () => {};
    const onReorder = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { user } = setup({ onReorder });
    const moveUp = screen.getByRole('button', { name: 'Move Doing up' });

    await user.click(moveUp);
    await user.click(moveUp);
    expect(onReorder).toHaveBeenCalledTimes(1);

    await act(() => {
      finish();
      return Promise.resolve();
    });
    await user.click(moveUp);
    expect(onReorder).toHaveBeenCalledTimes(2);
  });

  it('shows reorder errors inline', async () => {
    const { user } = setup({ onReorder: () => Promise.reject(new Error('offline')) });

    await user.click(screen.getByRole('button', { name: 'Move Doing up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('deletes after choosing a reassignment target', async () => {
    const onDelete = vi
      .fn<StatusManagerProps['onDelete']>()
      .mockRejectedValueOnce(invariantError())
      .mockResolvedValueOnce(undefined);
    const { user } = setup({ onDelete });

    await user.click(screen.getByRole('button', { name: 'Delete Doing' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Delete Doing?' }));
    const select = dialog.getByLabelText('Move items to');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Choose a status', 'To do', 'Done']);
    const confirm = dialog.getByRole('button', { name: 'Delete status' });
    expect(confirm).toBeDisabled();

    await user.selectOptions(select, 'todo');
    await user.click(confirm);
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'At least one done status is required',
    );

    await user.click(confirm);
    expect(onDelete).toHaveBeenCalledTimes(2);
    expect(onDelete).toHaveBeenLastCalledWith('doing', 'todo');
    await waitFor(() => {
      expectDialogClosed();
    });
  });

  it('closes the delete dialog on cancel without deleting', async () => {
    const { props, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete Doing' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expectDialogClosed();
    });
    expect(props.onDelete).not.toHaveBeenCalled();
  });

  it('disables every write and shows the reason when canEdit is false', () => {
    setup({ canEdit: false, disabledReason: 'Custom statuses require Pro' });

    expect(screen.getByText('Custom statuses require Pro')).toBeInTheDocument();
    for (const control of [
      ...screen.getAllByRole('button'),
      ...screen.getAllByRole('textbox'),
      ...screen.getAllByRole('combobox'),
    ]) {
      expect(control).toBeDisabled();
    }
  });
});
