import type { ZodType } from 'zod';
import { apiErrorSchema, type ApiErrorIssue } from '../../shared/errors.js';

export type ApiQuery = Record<string, string | number | undefined>;

export interface ApiFetchOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: ApiQuery;
  schema?: ZodType<T>;
}

export interface ApiErrorDetails {
  status: number;
  code: string;
  message: string;
  entitlement?: string;
  issues?: ApiErrorIssue[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly entitlement?: string;
  readonly issues?: ApiErrorIssue[];

  constructor({ status, code, message, entitlement, issues }: ApiErrorDetails) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.entitlement = entitlement;
    this.issues = issues;
  }
}

export const isApiError = (err: unknown, code?: string): err is ApiError =>
  err instanceof ApiError && (code === undefined || err.code === code);

const buildUrl = (path: string, query: ApiQuery = {}): string => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(name, String(value));
    }
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
};

const toApiError = async (response: Response): Promise<ApiError> => {
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = apiErrorSchema.safeParse(body);
  if (parsed.success) {
    return new ApiError({ status: response.status, ...parsed.data.error });
  }
  return new ApiError({
    status: response.status,
    code: 'unknown',
    message: `Request failed (status ${String(response.status)})`,
  });
};

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions<T> & { schema: ZodType<T> },
): Promise<T>;
export async function apiFetch(
  path: string,
  options?: Omit<ApiFetchOptions<never>, 'schema'>,
): Promise<undefined>;
export async function apiFetch<T>(
  path: string,
  { method = 'GET', body, query, schema }: ApiFetchOptions<T> = {},
): Promise<T | undefined> {
  const response = await fetch(buildUrl(path, query), {
    method,
    credentials: 'same-origin',
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  if (response.status === 204 || !schema) {
    return undefined;
  }
  return schema.parse(await response.json());
}
