import { z } from 'zod';

export const PROJECT_KEY_RE = /^[A-Z][A-Z0-9]{1,9}$/;

export const projectSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  description: z.string(),
  archivedAt: z.iso.datetime().nullable(),
  lockedAt: z.iso.datetime().nullable(),
  statusesCustomizedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const projectListResponseSchema = z.object({
  projects: z.array(projectSchema),
});

export const createProjectInputSchema = z.object({
  key: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(
      z
        .string()
        .regex(
          PROJECT_KEY_RE,
          'Project key must be 2 to 10 uppercase letters or digits starting with a letter',
        ),
    ),
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(100, 'Name must be at most 100 characters'),
  description: z.string().max(10_000, 'Description must be at most 10,000 characters').default(''),
});

export const updateProjectInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required')
      .max(100, 'Name must be at most 100 characters')
      .optional(),
    description: z.string().max(10_000, 'Description must be at most 10,000 characters').optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.description !== undefined, {
    message: 'At least one of name or description must be provided',
  });

export const listProjectsQuerySchema = z.object({
  archived: z.enum(['active', 'archived', 'all']).default('active'),
});

export type Project = z.infer<typeof projectSchema>;
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;
export type CreateProjectInput = z.input<typeof createProjectInputSchema>;
export type ParsedCreateProjectInput = z.output<typeof createProjectInputSchema>;
export type UpdateProjectInput = z.input<typeof updateProjectInputSchema>;
export type ParsedUpdateProjectInput = z.output<typeof updateProjectInputSchema>;
export type ListProjectsQuery = z.output<typeof listProjectsQuerySchema>;
