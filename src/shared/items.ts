import { z } from 'zod';
import { itemStatusSchema, statusCategorySchema } from './statuses.js';

const itemTitleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(500, 'Title must be at most 500 characters');

const itemDescriptionSchema = z
  .string()
  .max(50_000, 'Description must be at most 50,000 characters');

const itemPrioritySchema = z.number().int().min(0).max(4);

const nonEmptyTrimmedString = (field: string) =>
  z.string().trim().min(1, `${field} must not be empty`);

const statusTargetMessage = 'Provide either statusKey or statusId, not both';

const hasMutuallyExclusiveStatusTarget = (data: { statusKey?: string; statusId?: string }) =>
  !(data.statusKey !== undefined && data.statusId !== undefined);

export const itemSchema = z.object({
  id: z.string(),
  ref: z.string(),
  projectId: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  description: z.string(),
  status: itemStatusSchema,
  priority: itemPrioritySchema,
  rank: z.string(),
  dueOn: z.iso.date().nullable(),
  completedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const itemListResponseSchema = z.object({
  items: z.array(itemSchema),
});

export const createItemInputSchema = z
  .object({
    title: itemTitleSchema,
    description: itemDescriptionSchema.default(''),
    statusKey: nonEmptyTrimmedString('statusKey').optional(),
    statusId: nonEmptyTrimmedString('statusId').optional(),
    priority: itemPrioritySchema.default(0),
    dueOn: z.iso.date().nullable().default(null),
  })
  .refine(hasMutuallyExclusiveStatusTarget, {
    message: statusTargetMessage,
    path: ['statusKey'],
  });

export const updateItemInputSchema = z
  .object({
    title: itemTitleSchema.optional(),
    description: itemDescriptionSchema.optional(),
    statusKey: nonEmptyTrimmedString('statusKey').optional(),
    statusId: nonEmptyTrimmedString('statusId').optional(),
    priority: itemPrioritySchema.optional(),
    dueOn: z.iso.date().nullable().optional(),
  })
  .strict()
  .refine(hasMutuallyExclusiveStatusTarget, {
    message: statusTargetMessage,
    path: ['statusKey'],
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.description !== undefined ||
      data.statusKey !== undefined ||
      data.statusId !== undefined ||
      data.priority !== undefined ||
      data.dueOn !== undefined,
    {
      message: 'At least one field must be provided',
    },
  );

export const moveItemInputSchema = z
  .object({
    statusKey: nonEmptyTrimmedString('statusKey').optional(),
    statusId: nonEmptyTrimmedString('statusId').optional(),
    afterItemId: nonEmptyTrimmedString('afterItemId').optional(),
    beforeItemId: nonEmptyTrimmedString('beforeItemId').optional(),
  })
  .strict()
  .refine(hasMutuallyExclusiveStatusTarget, {
    message: statusTargetMessage,
    path: ['statusKey'],
  });

export const listItemsQuerySchema = z
  .object({
    statusKey: nonEmptyTrimmedString('statusKey').optional(),
    statusId: nonEmptyTrimmedString('statusId').optional(),
    category: statusCategorySchema.optional(),
    priority: z
      .union([
        itemPrioritySchema,
        z
          .string()
          .regex(/^[0-4]$/, 'Priority must be an integer between 0 and 4')
          .transform(Number),
      ])
      .optional(),
    q: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : undefined)),
  })
  .refine(hasMutuallyExclusiveStatusTarget, {
    message: statusTargetMessage,
    path: ['statusKey'],
  });

export type Item = z.infer<typeof itemSchema>;
export type ItemListResponse = z.infer<typeof itemListResponseSchema>;
export type CreateItemInput = z.input<typeof createItemInputSchema>;
export type ParsedCreateItemInput = z.output<typeof createItemInputSchema>;
export type UpdateItemInput = z.input<typeof updateItemInputSchema>;
export type ParsedUpdateItemInput = z.output<typeof updateItemInputSchema>;
export type MoveItemInput = z.input<typeof moveItemInputSchema>;
export type ParsedMoveItemInput = z.output<typeof moveItemInputSchema>;
export type ListItemsQuery = z.input<typeof listItemsQuerySchema>;
export type ParsedListItemsQuery = z.output<typeof listItemsQuerySchema>;
