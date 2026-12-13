import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class DomainError extends Error {
  readonly code: string;
  readonly status: ContentfulStatusCode;

  constructor(code: string, message: string, status: ContentfulStatusCode) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.status = status;
  }
}
