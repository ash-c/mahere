import { Hono } from 'hono';

export const createAppRoutes = () => {
  const router = new Hono();

  router.all('*', (c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));

  return router;
};
