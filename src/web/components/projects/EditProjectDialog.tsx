import { Button, Dialog, Field, Input, Portal, Textarea, VStack } from '@chakra-ui/react';
import { useState, type FormEvent } from 'react';
import { updateProjectInputSchema, type Project } from '../../../shared/projects.js';
import { getApiErrorMessages } from '../../api/errors.js';
import { useUpdateProject } from '../../api/projects.js';
import { ErrorAlert } from '../ErrorAlert.js';

export interface EditProjectDialogProps {
  project: Project;
  disabled: boolean;
}

export const EditProjectDialog = ({ project, disabled }: EditProjectDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [errors, setErrors] = useState<string[]>([]);
  const updateProject = useUpdateProject();

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (open) {
      setName(project.name);
      setDescription(project.description);
      setErrors([]);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrors([]);

    const parsed = updateProjectInputSchema.safeParse({ name, description });
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }

    try {
      await updateProject.mutateAsync({ project: project.key, input: parsed.data });
      setIsOpen(false);
    } catch (err) {
      setErrors(getApiErrorMessages(err));
    }
  };

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(details) => handleOpenChange(details.open)}
      closeOnInteractOutside={!updateProject.isPending}
      closeOnEscape={!updateProject.isPending}
      lazyMount
      unmountOnExit
    >
      <Dialog.Trigger asChild>
        <Button size="xs" variant="outline" aria-label={`Edit ${project.name}`} disabled={disabled}>
          Edit
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <form onSubmit={handleSubmit} noValidate>
              <Dialog.Header>
                <Dialog.Title>Edit {project.key}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <VStack align="start" gap={4}>
                  <Field.Root required>
                    <Field.Label>Name</Field.Label>
                    <Input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      maxLength={100}
                      autoComplete="off"
                    />
                  </Field.Root>

                  <Field.Root>
                    <Field.Label>Description</Field.Label>
                    <Textarea
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      rows={3}
                    />
                  </Field.Root>

                  {errors.length > 0 && <ErrorAlert messages={errors} />}
                </VStack>
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button variant="outline" disabled={updateProject.isPending}>
                    Cancel
                  </Button>
                </Dialog.ActionTrigger>
                <Button type="submit" colorPalette="teal" loading={updateProject.isPending}>
                  Save changes
                </Button>
              </Dialog.Footer>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
