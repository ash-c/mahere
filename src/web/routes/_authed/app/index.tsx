import { Box, Heading, Text, VStack } from '@chakra-ui/react';
import { createFileRoute } from '@tanstack/react-router';
import { useMe } from '../../../auth/client.js';

const AppPage = () => {
  const me = useMe();
  const name = me.data?.user.name;

  return (
    <Box maxW="2xl" mx="auto" py={10} px={6}>
      <VStack align="start" gap={6}>
        <Heading as="h1" size="2xl">
          {name ? `Welcome, ${name}` : 'Welcome'}
        </Heading>
        <Box borderWidth="1px" borderRadius="md" p={4} w="full">
          {me.isPending && <Text>Loading account...</Text>}
          {me.isError && <Text color="red.600">Unable to load account details.</Text>}
          {me.isSuccess && (
            <Text>
              Signed in as {me.data.user.email} · {me.data.plan}
            </Text>
          )}
        </Box>
      </VStack>
    </Box>
  );
};

export const Route = createFileRoute('/_authed/app/')({
  component: AppPage,
});
