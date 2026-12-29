import { Box, Button, Heading, HStack, SimpleGrid, Text, VStack } from '@chakra-ui/react';
import { useState } from 'react';
import { getApiErrorMessages } from '../../api/errors.js';
import { useProjects } from '../../api/projects.js';
import { useMe } from '../../auth/client.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { CreateProjectDialog } from './CreateProjectDialog.js';
import { ProjectCard } from './ProjectCard.js';
import { FREE_PROJECT_LIMIT } from './projectErrors.js';

type DashboardFilter = 'active' | 'archived';

export const ProjectsDashboard = () => {
  const [filter, setFilter] = useState<DashboardFilter>('active');
  const me = useMe();
  const isFree = me.data?.plan === 'free';
  const projects = useProjects(filter);
  const allProjects = useProjects('all', { enabled: isFree });

  return (
    <Box maxW="6xl" mx="auto" py={10} px={6}>
      <VStack align="start" gap={6}>
        <HStack justify="space-between" align="start" wrap="wrap" gap={4} w="full">
          <VStack align="start" gap={1}>
            <Heading as="h1" size="2xl">
              Projects
            </Heading>
            {isFree && allProjects.isSuccess && (
              <Text color="fg.muted">
                {`${String(allProjects.data.length)} of ${String(FREE_PROJECT_LIMIT)} projects used (archived projects count)`}
              </Text>
            )}
          </VStack>
          <CreateProjectDialog triggerLabel="New project" />
        </HStack>

        {me.isError && <ErrorAlert messages={['Unable to load account details.']} />}

        <HStack role="group" aria-label="Filter projects" gap={2}>
          <Button
            size="sm"
            variant={filter === 'active' ? 'solid' : 'outline'}
            aria-pressed={filter === 'active'}
            onClick={() => setFilter('active')}
          >
            Active
          </Button>
          <Button
            size="sm"
            variant={filter === 'archived' ? 'solid' : 'outline'}
            aria-pressed={filter === 'archived'}
            onClick={() => setFilter('archived')}
          >
            Archived
          </Button>
        </HStack>

        {projects.isPending && <Text>Loading projects...</Text>}

        {projects.isError && <ErrorAlert messages={getApiErrorMessages(projects.error)} />}

        {projects.isSuccess && projects.data.length === 0 && (
          <Box borderWidth="1px" borderRadius="md" p={6} w="full">
            <VStack align="start" gap={3}>
              <Text>
                {filter === 'active' ? 'No active projects yet.' : 'No archived projects.'}
              </Text>
              {filter === 'active' && <CreateProjectDialog triggerLabel="Create project" />}
            </VStack>
          </Box>
        )}

        {projects.isSuccess && projects.data.length > 0 && (
          <SimpleGrid columns={{ base: 1, md: 2 }} gap={4} w="full">
            {projects.data.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </SimpleGrid>
        )}
      </VStack>
    </Box>
  );
};
