import { Box, Button, Heading, HStack, Switch, Text, VStack } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { authClient, useMe } from '../../auth/client.js';
import {
  hasOptedOutOfCapture,
  identifyUser,
  resetPosthog,
  setCaptureOptOut,
} from '../../observability/posthog.js';

const AppPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [optedOut, setOptedOut] = useState(() => hasOptedOutOfCapture());

  useEffect(() => {
    if (me.isSuccess) {
      identifyUser(me.data.user.id, me.data.plan);
    }
  }, [me.isSuccess, me.data?.user.id, me.data?.plan]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await authClient.signOut();
      resetPosthog();
      queryClient.removeQueries({ queryKey: ['app', 'me'] });
      queryClient.removeQueries({ queryKey: ['auth', 'session'] });
      await navigate({ to: '/' });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <Box maxW="2xl" mx="auto" py={16} px={6}>
      <VStack align="start" gap={6}>
        <HStack justify="space-between" w="full" wrap="wrap" gap={4}>
          <Heading as="h1" size="2xl">
            Mahere
          </Heading>
          <Button variant="outline" onClick={handleSignOut} loading={isSigningOut}>
            Sign out
          </Button>
        </HStack>

        <Box borderWidth="1px" borderRadius="md" p={4} w="full">
          {me.isPending && <Text>Loading account...</Text>}
          {me.isError && <Text color="red.600">Unable to load account details.</Text>}
          {me.isSuccess && (
            <Text>
              Signed in as {me.data.user.email} · {me.data.plan}
            </Text>
          )}
        </Box>

        <Box borderWidth="1px" borderRadius="md" p={4} w="full">
          <VStack align="start" gap={3}>
            <Heading as="h2" size="md">
              Privacy
            </Heading>
            <Switch.Root
              checked={!optedOut}
              onCheckedChange={(details) => {
                const nextOptedOut = !details.checked;
                setCaptureOptOut(nextOptedOut);
                setOptedOut(nextOptedOut);
              }}
            >
              <Switch.HiddenInput />
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Switch.Label>Share anonymous error reports and usage analytics</Switch.Label>
            </Switch.Root>
            <Text fontSize="sm" color="fg.muted">
              Applies to this browser only. No task content or email address is ever sent.
            </Text>
          </VStack>
        </Box>
      </VStack>
    </Box>
  );
};

export const Route = createFileRoute('/_authed/app')({
  component: AppPage,
});
