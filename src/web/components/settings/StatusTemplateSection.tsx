import { Text } from '@chakra-ui/react';
import {
  useCreateTemplateStatus,
  useDeleteTemplateStatus,
  useReorderTemplateStatuses,
  useStatusTemplate,
  useUpdateTemplateStatus,
} from '../../api/status-template.js';
import { useMe } from '../../auth/client.js';
import { StatusManager } from '../statuses/StatusManager.js';
import { SettingsSection } from './SettingsSection.js';

export const StatusTemplateSection = () => {
  const me = useMe();
  const template = useStatusTemplate();
  const createStatus = useCreateTemplateStatus();
  const updateStatus = useUpdateTemplateStatus();
  const reorderStatuses = useReorderTemplateStatuses();
  const deleteStatus = useDeleteTemplateStatus();

  return (
    <SettingsSection title="Account status template">
      <Text fontSize="sm" color="fg.muted">
        Projects use these statuses until you customise a project&apos;s own.
      </Text>
      {template.isPending && <Text>Loading statuses...</Text>}
      {template.isError && !template.data && <Text color="red.600">Unable to load statuses.</Text>}
      {template.data && (
        <StatusManager
          statuses={template.data}
          canEdit={me.data?.plan === 'pro'}
          disabledReason={me.data?.plan === 'free' ? 'Custom statuses require Pro' : undefined}
          onCreate={createStatus.mutateAsync}
          onUpdate={(status, input) => updateStatus.mutateAsync({ status, input })}
          onReorder={reorderStatuses.mutateAsync}
          onDelete={(status, reassignTo) => deleteStatus.mutateAsync({ status, reassignTo })}
        />
      )}
    </SettingsSection>
  );
};
