import {
  Badge,
  Box,
  Button,
  Heading,
  HStack,
  Link as ChakraLink,
  Text,
  VStack,
} from '@chakra-ui/react';
import { useId, useState } from 'react';
import type { Project } from '../../../shared/projects.js';
import { getApiErrorMessages } from '../../api/errors.js';
import { useArchiveProject, useUnarchiveProject } from '../../api/projects.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { DeleteProjectDialog } from './DeleteProjectDialog.js';
import { EditProjectDialog } from './EditProjectDialog.js';

export interface ProjectCardProps {
  project: Project;
}

export const ProjectCard = ({ project }: ProjectCardProps) => {
  const headingId = useId();
  const [errors, setErrors] = useState<string[]>([]);
  const archiveProject = useArchiveProject();
  const unarchiveProject = useUnarchiveProject();

  const isArchived = project.archivedAt !== null;
  const isLocked = project.lockedAt !== null;
  const isArchivePending = archiveProject.isPending || unarchiveProject.isPending;

  const handleToggleArchive = async () => {
    setErrors([]);
    try {
      if (isArchived) {
        await unarchiveProject.mutateAsync(project.key);
      } else {
        await archiveProject.mutateAsync(project.key);
      }
    } catch (err) {
      setErrors(getApiErrorMessages(err));
    }
  };

  return (
    <Box
      as="article"
      aria-labelledby={headingId}
      borderWidth="1px"
      borderRadius="md"
      p={4}
      w="full"
    >
      <VStack align="start" gap={3}>
        <HStack justify="space-between" align="start" wrap="wrap" gap={2} w="full">
          <HStack gap={2} wrap="wrap">
            <Badge variant="subtle" fontFamily="mono">
              {project.key}
            </Badge>
            <Heading as="h2" size="md" id={headingId}>
              {project.name}
            </Heading>
          </HStack>
          <HStack gap={2}>
            {isArchived && <Badge colorPalette="gray">Archived</Badge>}
            {isLocked && <Badge colorPalette="orange">Locked</Badge>}
          </HStack>
        </HStack>

        {project.description && (
          <Text color="fg.muted" lineClamp={2}>
            {project.description}
          </Text>
        )}

        {isLocked && (
          <Text fontSize="sm" color="orange.700">
            Locked (read-only). Delete this project or upgrade to Pro to unlock.
          </Text>
        )}

        {errors.length > 0 && <ErrorAlert messages={errors} />}

        <HStack wrap="wrap" gap={2} pt={1}>
          <ChakraLink
            href={`/app/projects/${encodeURIComponent(project.key)}`}
            aria-label={`Open board: ${project.name}`}
            fontSize="sm"
            fontWeight="medium"
            color="teal.600"
            mr={2}
          >
            Open board
          </ChakraLink>
          <EditProjectDialog project={project} disabled={isLocked} />
          <Button
            size="xs"
            variant="outline"
            aria-label={`${isArchived ? 'Unarchive' : 'Archive'} ${project.name}`}
            disabled={isLocked}
            loading={isArchivePending}
            onClick={handleToggleArchive}
          >
            {isArchived ? 'Unarchive' : 'Archive'}
          </Button>
          <DeleteProjectDialog project={project} />
        </HStack>
      </VStack>
    </Box>
  );
};
