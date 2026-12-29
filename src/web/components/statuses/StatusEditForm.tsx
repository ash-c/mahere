import { Button, Field, HStack, Input, Stack, VStack } from '@chakra-ui/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  updateStatusInputSchema,
  type Status,
  type UpdateStatusInput,
} from '../../../shared/statuses.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { CategoryField } from './CategoryField.js';
import { useStatusAction } from './useStatusAction.js';

export interface StatusEditFormProps {
  status: Status;
  onUpdate: (status: string, input: UpdateStatusInput) => Promise<unknown>;
  onClose: () => void;
}

export const StatusEditForm = ({ status, onUpdate, onClose }: StatusEditFormProps) => {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(status.name);
  const [category, setCategory] = useState(status.category);
  const { isBusy, errors, setErrors, run } = useStatusAction();

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = updateStatusInputSchema.safeParse({ name, category });
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    const changes: UpdateStatusInput = {
      ...(parsed.data.name !== status.name && { name: parsed.data.name }),
      ...(parsed.data.category !== status.category && { category: parsed.data.category }),
    };
    if (Object.keys(changes).length === 0 || (await run(() => onUpdate(status.key, changes)))) {
      onClose();
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate aria-label={`Edit ${status.name}`}>
      <VStack align="start" gap={3}>
        <Stack direction={{ base: 'column', md: 'row' }} gap={3} w="full">
          <Field.Root>
            <Field.Label>Name</Field.Label>
            <Input
              ref={nameRef}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
            />
          </Field.Root>
          <CategoryField value={category} onChange={setCategory} />
        </Stack>
        {errors.length > 0 && <ErrorAlert messages={errors} />}
        <HStack gap={2}>
          <Button type="submit" size="sm" colorPalette="teal" loading={isBusy}>
            Save
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={isBusy}>
            Cancel
          </Button>
        </HStack>
      </VStack>
    </form>
  );
};
