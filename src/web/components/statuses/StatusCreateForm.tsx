import { Button, Field, Heading, Input, Stack, VStack } from '@chakra-ui/react';
import { useState, type FormEvent } from 'react';
import {
  createStatusInputSchema,
  type CreateStatusInput,
  type StatusCategory,
} from '../../../shared/statuses.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { CategoryField } from './CategoryField.js';
import { useStatusAction } from './useStatusAction.js';

export interface StatusCreateFormProps {
  canEdit: boolean;
  onCreate: (input: CreateStatusInput) => Promise<unknown>;
}

export const StatusCreateForm = ({ canEdit, onCreate }: StatusCreateFormProps) => {
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<StatusCategory>('unstarted');
  const { isBusy, errors, setErrors, run } = useStatusAction();

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = createStatusInputSchema.safeParse({ key, name, category });
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    if (await run(() => onCreate(parsed.data))) {
      setKey('');
      setName('');
      setCategory('unstarted');
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate aria-label="Add status">
      <VStack align="start" gap={3}>
        <Heading as="h3" size="sm">
          Add status
        </Heading>
        <Stack direction={{ base: 'column', md: 'row' }} gap={3} w="full" align="start">
          <Field.Root disabled={!canEdit}>
            <Field.Label>Key</Field.Label>
            <Input
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="in_review"
              autoComplete="off"
              autoCapitalize="none"
            />
            <Field.HelperText>Can&apos;t be changed later.</Field.HelperText>
          </Field.Root>
          <Field.Root disabled={!canEdit}>
            <Field.Label>Name</Field.Label>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="In review"
              autoComplete="off"
            />
          </Field.Root>
          <CategoryField value={category} onChange={setCategory} disabled={!canEdit} />
        </Stack>
        {errors.length > 0 && <ErrorAlert messages={errors} />}
        <Button type="submit" size="sm" colorPalette="teal" disabled={!canEdit} loading={isBusy}>
          Add status
        </Button>
      </VStack>
    </form>
  );
};
