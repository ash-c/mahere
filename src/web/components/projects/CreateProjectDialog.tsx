import { Button, Dialog, Field, Input, Portal, Textarea, VStack } from '@chakra-ui/react';
import { useState, type FormEvent } from 'react';
import { createProjectInputSchema } from '../../../shared/projects.js';
import { useCreateProject } from '../../api/projects.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { formatCreateProjectError, splitCreateValidationIssues } from './projectErrors.js';

export interface CreateProjectDialogProps {
  triggerLabel: string;
}

export const CreateProjectDialog = ({ triggerLabel }: CreateProjectDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [keyError, setKeyError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const createProject = useCreateProject();

  const reset = () => {
    setKey('');
    setName('');
    setDescription('');
    setKeyError(null);
    setFormErrors([]);
  };

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) {
      reset();
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setKeyError(null);
    setFormErrors([]);

    const parsed = createProjectInputSchema.safeParse({ key, name, description });
    if (!parsed.success) {
      const nextErrors = splitCreateValidationIssues(parsed.error.issues);
      setKeyError(nextErrors.keyError);
      setFormErrors(nextErrors.formErrors);
      return;
    }

    try {
      await createProject.mutateAsync(parsed.data);
      reset();
      setIsOpen(false);
    } catch (err) {
      const nextErrors = formatCreateProjectError(err);
      setKeyError(nextErrors.keyError);
      setFormErrors(nextErrors.formErrors);
    }
  };

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(details) => handleOpenChange(details.open)}
      closeOnInteractOutside={!createProject.isPending}
      closeOnEscape={!createProject.isPending}
      lazyMount
      unmountOnExit
    >
      <Dialog.Trigger asChild>
        <Button colorPalette="teal" size="sm">
          {triggerLabel}
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <form onSubmit={handleSubmit} noValidate>
              <Dialog.Header>
                <Dialog.Title>Create project</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <VStack align="start" gap={4}>
                  <Field.Root invalid={keyError !== null} required>
                    <Field.Label>Key</Field.Label>
                    <Input
                      value={key}
                      onChange={(event) => {
                        setKey(event.target.value.toUpperCase());
                        setKeyError(null);
                      }}
                      placeholder="MAHERE"
                      maxLength={10}
                      autoComplete="off"
                    />
                    <Field.HelperText>
                      2 to 10 uppercase letters or digits starting with a letter. Can&apos;t be
                      changed later.
                    </Field.HelperText>
                    {keyError !== null && <Field.ErrorText>{keyError}</Field.ErrorText>}
                  </Field.Root>

                  <Field.Root required>
                    <Field.Label>Name</Field.Label>
                    <Input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Mahere"
                      maxLength={100}
                      autoComplete="off"
                    />
                  </Field.Root>

                  <Field.Root>
                    <Field.Label>Description</Field.Label>
                    <Textarea
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Optional short description"
                      rows={3}
                    />
                  </Field.Root>

                  {formErrors.length > 0 && <ErrorAlert messages={formErrors} />}
                </VStack>
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button variant="outline" disabled={createProject.isPending}>
                    Cancel
                  </Button>
                </Dialog.ActionTrigger>
                <Button type="submit" colorPalette="teal" loading={createProject.isPending}>
                  Create project
                </Button>
              </Dialog.Footer>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
