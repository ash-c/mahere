import { z } from 'zod';

export const STATUS_CATEGORIES = ['backlog', 'unstarted', 'started', 'done', 'cancelled'] as const;

export const statusCategorySchema = z.enum(STATUS_CATEGORIES);

export const statusSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  category: statusCategorySchema,
  position: z.number().int(),
});

export const itemStatusSchema = statusSchema.omit({ position: true });

export const statusListResponseSchema = z.object({
  statuses: z.array(statusSchema),
});

export type StatusCategory = z.infer<typeof statusCategorySchema>;
export type Status = z.infer<typeof statusSchema>;
export type ItemStatus = z.infer<typeof itemStatusSchema>;
export type StatusListResponse = z.infer<typeof statusListResponseSchema>;
