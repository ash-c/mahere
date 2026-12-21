import type { Context } from 'hono';
import type { z } from 'zod';
import { DomainError } from '../errors.js';

const formatIssues = (issues: z.core.$ZodIssue[]) =>
  issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));

export const parseBody = async <T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.output<T>> => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new DomainError('validation_error', 'Invalid request', 400, {
      issues: [{ path: '', message: 'Invalid JSON body' }],
    });
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new DomainError('validation_error', 'Invalid request', 400, {
      issues: formatIssues(result.error.issues),
    });
  }

  return result.data;
};

export const parseQuery = <T extends z.ZodType>(c: Context, schema: T): z.output<T> => {
  const result = schema.safeParse(c.req.query());
  if (!result.success) {
    throw new DomainError('validation_error', 'Invalid request', 400, {
      issues: formatIssues(result.error.issues),
    });
  }

  return result.data;
};
