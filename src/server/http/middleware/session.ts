import type { MiddlewareHandler } from 'hono';
import { ALLOWED_HOSTS, type Auth } from '../../auth/auth.js';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export interface SessionData {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface AppVariables {
  user: SessionUser;
  session: SessionData;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const matchesAllowedHost = (host: string): boolean => {
  const normalized = host.toLowerCase();
  return ALLOWED_HOSTS.some((pattern) => {
    const normalizedPattern = pattern.toLowerCase();
    if (normalizedPattern.includes('*')) {
      const escaped = normalizedPattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      return new RegExp(`^${escaped}$`).test(normalized);
    }
    return normalized === normalizedPattern;
  });
};

const isAllowedOrigin = (originHeader: string, requestUrl: string): boolean => {
  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  let reqUrl: URL;
  try {
    reqUrl = new URL(requestUrl);
  } catch {
    return false;
  }

  if (originUrl.origin === reqUrl.origin) {
    return true;
  }

  if (!matchesAllowedHost(originUrl.host)) {
    return false;
  }

  const isLocalhost = originUrl.hostname === 'localhost';
  if (isLocalhost) {
    return originUrl.protocol === 'http:' || originUrl.protocol === 'https:';
  }

  return originUrl.protocol === 'https:';
};

export const requireSameOrigin: MiddlewareHandler = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method.toUpperCase())) {
    await next();
    return;
  }

  const origin = c.req.header('origin');
  if (!origin || !isAllowedOrigin(origin, c.req.url)) {
    return c.json(
      {
        error: {
          code: 'csrf_failed',
          message: 'Cross-origin request rejected',
        },
      },
      403,
    );
  }

  await next();
};

export const requireSession = (
  resolveAuth: () => Auth,
): MiddlewareHandler<{ Variables: AppVariables }> => {
  return async (c, next) => {
    const auth = resolveAuth();
    const headers = new Headers(c.req.raw.headers);
    if (!headers.has('host')) {
      headers.set('host', new URL(c.req.url).host);
    }
    const result = await auth.api.getSession({ headers });
    if (!result) {
      return c.json(
        {
          error: {
            code: 'unauthenticated',
            message: 'Authentication required',
          },
        },
        401,
      );
    }

    c.set('user', {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
    });
    c.set('session', {
      id: result.session.id,
      userId: result.session.userId,
      expiresAt: result.session.expiresAt,
    });

    await next();
  };
};
