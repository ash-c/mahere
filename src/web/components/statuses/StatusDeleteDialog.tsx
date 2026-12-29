import { Button, Dialog, Field, NativeSelect, Portal, VStack } from '@chakra-ui/react';
import { useState } from 'react';
import type { Status } from '../../../shared/statuses.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { useStatusAction } from './useStatusAction.js';

export interface StatusDeleteDialogProps {
  status: Status;
  others: Status[];
  disabled: boolean;
  onDelete: (status: string, reassignTo: string) => Promise<unknown>;
}

export const StatusDeleteDialog = ({
  status,
  others,
  disabled,
  onDelete,
}: StatusDeleteDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [reassignTo, setReassignTo] = useState('');
  const { isBusy, errors, setErrors, run } = useStatusAction();

  const handleOpenChange = (open: boolean) => {
    if (isBusy) {
      return;
    }
    setIsOpen(open);
    setReassignTo('');
    setErrors([]);
  };

  const handleDelete = async () => {
    if (await run(() => onDelete(status.key, reassignTo))) {
      setIsOpen(false);
    }
  };

  return (
    <Dialog.Root
      role="alertdialog"
      open={isOpen}
      onOpenChange={(details) => handleOpenChange(details.open)}
      lazyMount
      unmountOnExit
    >
      <Dialog.Trigger asChild>
        <Button
          size="xs"
          variant="outline"
          colorPalette="red"
          aria-label={`Delete ${status.name}`}
          disabled={disabled}
        >
          Delete
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Delete {status.name}?</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <VStack align="start" gap={4}>
                <Dialog.Description>
                  Items with this status move to the status you choose. This can&apos;t be undone.
                </Dialog.Description>
                <Field.Root>
                  <Field.Label>Move items to</Field.Label>
                  <NativeSelect.Root>
                    <NativeSelect.Field
                      value={reassignTo}
                      onChange={(event) => setReassignTo(event.target.value)}
                    >
                      <option value="">Choose a status</option>
                      {others.map((other) => (
                        <option key={other.key} value={other.key}>
                          {other.name}
                        </option>
                      ))}
                    </NativeSelect.Field>
                    <NativeSelect.Indicator />
                  </NativeSelect.Root>
                </Field.Root>
                {errors.length > 0 && <ErrorAlert messages={errors} />}
              </VStack>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.ActionTrigger asChild>
                <Button variant="outline" disabled={isBusy}>
                  Cancel
                </Button>
              </Dialog.ActionTrigger>
              <Button
                colorPalette="red"
                onClick={handleDelete}
                disabled={reassignTo === ''}
                loading={isBusy}
              >
                Delete status
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
