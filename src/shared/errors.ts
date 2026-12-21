import { z } from 'zod';

export const apiErrorIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    entitlement: z.string().optional(),
    issues: z.array(apiErrorIssueSchema).optional(),
  }),
});

export type ApiErrorIssue = z.infer<typeof apiErrorIssueSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
