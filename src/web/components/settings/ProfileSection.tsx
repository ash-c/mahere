import { Button, Field, Input, Text, VStack } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { FIRST_NAME_MAX_LENGTH } from '../../../shared/auth.js';
import { invalidateKeys } from '../../api/invalidate.js';
import { queryKeys } from '../../api/queryKeys.js';
import { authClient, useMe } from '../../auth/client.js';
import { formatAuthError, type AuthClientError } from '../../auth/errors.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { SettingsSection } from './SettingsSection.js';

const formatUpdateError = (error: AuthClientError): string =>
  // formatAuthError's copy for this code is about creating an account.
  error.code === 'first_name_required' && error.message ? error.message : formatAuthError(error);

export const ProfileSection = () => {
  const queryClient = useQueryClient();
  const me = useMe();
  const [draft, setDraft] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const name = draft ?? me.data?.user.name ?? '';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setIsSaved(false);
    setErrorMessage(null);
    try {
      const { error } = await authClient.updateUser({ name });
      if (error) {
        setErrorMessage(formatUpdateError(error));
        return;
      }
      await invalidateKeys(queryClient, [queryKeys.me(), queryKeys.session()]);
      setDraft(name.trim());
      setIsSaved(true);
    } catch {
      setErrorMessage(formatAuthError({}));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsSection title="Profile">
      {me.isPending && <Text>Loading profile...</Text>}
      {me.isError && !me.data && <Text color="red.600">Unable to load your profile.</Text>}
      {me.data && (
        <form onSubmit={handleSubmit} noValidate>
          <VStack align="start" gap={3}>
            <Field.Root invalid={errorMessage !== null} disabled={isSaving}>
              <Field.Label>First name</Field.Label>
              <Input
                value={name}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setIsSaved(false);
                }}
                maxLength={FIRST_NAME_MAX_LENGTH}
                autoComplete="given-name"
              />
            </Field.Root>
            {errorMessage && <ErrorAlert messages={[errorMessage]} />}
            <Button type="submit" size="sm" colorPalette="teal" loading={isSaving}>
              Save name
            </Button>
            <Text role="status" fontSize="sm" color="fg.muted">
              {isSaved ? 'Name saved.' : ''}
            </Text>
          </VStack>
        </form>
      )}
    </SettingsSection>
  );
};
