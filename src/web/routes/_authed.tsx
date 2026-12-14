import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { authClient } from '../auth/client.js';

const AuthedLayout = () => <Outlet />;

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
