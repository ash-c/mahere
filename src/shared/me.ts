import { z } from 'zod';

export const meResponseSchema = z.object({
  user: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
  }),
  plan: z.enum(['free', 'pro']),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
