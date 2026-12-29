import { Badge, Box, Heading, HStack, Link as ChakraLink, Text, VStack } from '@chakra-ui/react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link as RouterLink } from '@tanstack/react-router';
import { fetchHealth } from '../api/health.js';
import { queryKeys } from '../api/queryKeys.js';
import { authClient } from '../auth/client.js';

const HomePage = () => {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
  });
  const session = useQuery({
    queryKey: queryKeys.session(),
    queryFn: async () => {
      const result = await authClient.getSession();
      return result.data;
    },
    retry: false,
  });
  const isSignedIn = Boolean(session.data?.session);

  return (
    <Box maxW="2xl" mx="auto" py={16} px={6}>
      <VStack align="start" gap={6}>
        <HStack justify="space-between" w="full" align="start" wrap="wrap" gap={4}>
          <VStack align="start" gap={2}>
            <Heading as="h1" size="3xl">
              Mahere
            </Heading>
            <Text color="fg.muted" fontSize="lg">
              Task tracker for solo developers.
            </Text>
          </VStack>

          {isSignedIn ? (
            <ChakraLink asChild colorPalette="teal" fontWeight="medium">
              <RouterLink to="/app">Open app</RouterLink>
            </ChakraLink>
          ) : (
            <HStack gap={4}>
              <ChakraLink asChild colorPalette="teal" fontWeight="medium">
                <RouterLink to="/sign-in">Sign in</RouterLink>
              </ChakraLink>
              <ChakraLink asChild colorPalette="teal" fontWeight="medium">
                <RouterLink to="/sign-up">Sign up</RouterLink>
              </ChakraLink>
            </HStack>
          )}
        </HStack>

        <Box borderWidth="1px" borderRadius="md" p={4} w="full">
          <VStack align="start" gap={2}>
            <Heading as="h2" size="md">
              API health
            </Heading>
            {health.isPending && <Text>Checking API health...</Text>}
            {health.isSuccess && (
              <HStack gap={3} wrap="wrap">
                <Badge colorPalette="green">Healthy</Badge>
                <Text>
                  Environment: {health.data.env} | Database: {health.data.db}
                </Text>
              </HStack>
            )}
            {health.isError && (
              <HStack gap={3} wrap="wrap">
                <Badge colorPalette="red">Unhealthy</Badge>
                <Text>API health check failed.</Text>
              </HStack>
            )}
          </VStack>
        </Box>
      </VStack>
    </Box>
  );
};

export const Route = createFileRoute('/')({
  component: HomePage,
});
