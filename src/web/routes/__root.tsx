import { Box } from '@chakra-ui/react';
import { createRootRoute, Outlet } from '@tanstack/react-router';
import { NotFoundView } from '../components/NotFoundView.js';

const RootLayout = () => (
  <Box as="main" minH="100vh" bg="bg">
    <Outlet />
  </Box>
);

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundView,
});
