import { Button, Dialog, Field, Input, Portal, VStack } from '@chakra-ui/react';
import { useState } from 'react';
import type { Project } from '../../../shared/projects.js';
import { getApiErrorMessages } from '../../api/errors.js';
import { useDeleteProject } from '../../api/projects.js';
import { ErrorAlert } from '../ErrorAlert.js';

export interface DeleteProjectDialogProps {
  project: Project;
}

export const DeleteProjectDialog = ({ project }: DeleteProjectDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const deleteProject = useDeleteProject();

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    setConfirmation('');
    setErrors([]);
  };

  const isConfirmed = confirmation.trim() === project.key;

  const handleDelete = async () => {
    setErrors([]);
    try {
      await deleteProject.mutateAsync(project.key);
      setIsOpen(false);
    } catch (err) {
      setErrors(getApiErrorMessages(err));
    }
  };

  return (
    <Dialog.Root
      role="alertdialog"
      open={isOpen}
      onOpenChange={(details) => handleOpenChange(details.open)}
      closeOnInteractOutside={!deleteProject.isPending}
      closeOnEscape={!deleteProject.isPending}
      lazyMount
      unmountOnExit
    >
      <Dialog.Trigger asChild>
        <Button
          size="xs"
          variant="outline"
          colorPalette="red"
          aria-label={`Delete ${project.name}`}
        >
          Delete
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Delete {project.name}?</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <VStack align="start" gap={4}>
                <Dialog.Description>
                  This permanently deletes {project.name} ({project.key}) and all of its items. This
                  can&apos;t be undone.
                </Dialog.Description>
                <Field.Root required>
                  <Field.Label>Type {project.key} to confirm</Field.Label>
                  <Input
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    placeholder={project.key}
                    autoComplete="off"
                  />
                </Field.Root>
                {errors.length > 0 && <ErrorAlert messages={errors} />}
              </VStack>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.ActionTrigger asChild>
                <Button variant="outline" disabled={deleteProject.isPending}>
                  Cancel
                </Button>
              </Dialog.ActionTrigger>
              <Button
                colorPalette="red"
                onClick={handleDelete}
                disabled={!isConfirmed}
                loading={deleteProject.isPending}
              >
                Delete project
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
