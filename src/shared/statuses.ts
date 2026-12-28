import { z } from 'zod';

export const STATUS_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;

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

export const createStatusInputSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(
      STATUS_KEY_RE,
      'Status key must be 1 to 32 lowercase letters, digits, or underscores starting with a letter',
    ),
  name: z.string().trim().min(1, 'Name is required').max(50, 'Name must be at most 50 characters'),
  category: statusCategorySchema,
});

export const updateStatusInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required')
      .max(50, 'Name must be at most 50 characters')
      .optional(),
    category: statusCategorySchema.optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.category !== undefined, {
    message: 'At least one of name or category must be provided',
  });

export const reorderStatusesInputSchema = z.object({
  statuses: z
    .array(z.string().trim().min(1, 'Status identifier is required'))
    .min(1, 'At least one status is required'),
});

export const deleteStatusInputSchema = z.object({
  reassignTo: z.string().trim().min(1, 'reassignTo is required'),
});

export type StatusCategory = z.infer<typeof statusCategorySchema>;
export type Status = z.infer<typeof statusSchema>;
export type ItemStatus = z.infer<typeof itemStatusSchema>;
export type StatusListResponse = z.infer<typeof statusListResponseSchema>;
export type CreateStatusInput = z.input<typeof createStatusInputSchema>;
export type ParsedCreateStatusInput = z.output<typeof createStatusInputSchema>;
export type UpdateStatusInput = z.input<typeof updateStatusInputSchema>;
export type ParsedUpdateStatusInput = z.output<typeof updateStatusInputSchema>;
export type ReorderStatusesInput = z.input<typeof reorderStatusesInputSchema>;
export type ParsedReorderStatusesInput = z.output<typeof reorderStatusesInputSchema>;
export type DeleteStatusInput = z.input<typeof deleteStatusInputSchema>;
export type ParsedDeleteStatusInput = z.output<typeof deleteStatusInputSchema>;
