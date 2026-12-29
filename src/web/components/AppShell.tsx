import { Badge, Box, Button, HStack, Link as ChakraLink } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { queryKeys } from '../api/queryKeys.js';
import { authClient, useMe } from '../auth/client.js';
import { identifyUser, resetPosthog } from '../observability/posthog.js';

export interface AppShellProps {
  children: ReactNode;
}

export const AppShell = ({ children }: AppShellProps) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const [isSigningOut, setIsSigningOut] = useState(false);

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
      queryClient.removeQueries({ queryKey: queryKeys.account() });
      queryClient.removeQueries({ queryKey: queryKeys.session() });
      await navigate({ to: '/' });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <>
      <Box as="nav" aria-label="Main" borderBottomWidth="1px" px={6} py={3}>
        <HStack justify="space-between" wrap="wrap" gap={4} maxW="6xl" mx="auto">
          <HStack gap={6}>
            <ChakraLink asChild fontWeight="bold" fontSize="lg">
              <RouterLink to="/app" activeOptions={{ exact: true }}>
                Mahere
              </RouterLink>
            </ChakraLink>
            <ChakraLink asChild>
              <RouterLink to="/app/settings">Settings</RouterLink>
            </ChakraLink>
          </HStack>
          <HStack gap={4}>
            {me.data && (
              <Badge colorPalette={me.data.plan === 'pro' ? 'teal' : 'gray'}>
                {me.data.plan === 'pro' ? 'Pro' : 'Free'}
              </Badge>
            )}
            <Button size="sm" variant="outline" onClick={handleSignOut} loading={isSigningOut}>
              Sign out
            </Button>
          </HStack>
        </HStack>
      </Box>
      {children}
    </>
  );
};
