import {
  createFileRoute,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { authClient } from '../auth/client.js';
import { AppShell } from '../components/AppShell.js';

const AuthedLayout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { data, isPending, isRefetching, refetch } = authClient.useSession();
  const [hasRefetched, setHasRefetched] = useState(false);
  const hasRedirected = useRef(false);
  const hasRequestedRefetch = useRef(false);

  const isSessionMissing = !isPending && !isRefetching && !data?.session;

  useEffect(() => {
    if (!isSessionMissing || hasRefetched || hasRequestedRefetch.current) {
      return;
    }
    hasRequestedRefetch.current = true;
    void refetch().finally(() => {
      setHasRefetched(true);
    });
  }, [hasRefetched, isSessionMissing, refetch]);

  useEffect(() => {
    if (hasRedirected.current || !hasRefetched || !isSessionMissing) {
      return;
    }
    hasRedirected.current = true;
    void navigate({
      to: '/sign-in',
      search: {
        redirect: location.pathname,
      },
      replace: true,
    });
  }, [hasRefetched, isSessionMissing, location.pathname, navigate]);

  if (hasRefetched && isSessionMissing) {
    return null;
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
};

export const Route = createFileRoute('/_authed')({
  beforeLoad: async ({ location }) => {
    const result = await authClient.getSession();
    if (!result.data?.session) {
      throw redirect({
        to: '/sign-in',
        search: {
          redirect: location.pathname,
        },
      });
    }
  },
  component: AuthedLayout,
});
