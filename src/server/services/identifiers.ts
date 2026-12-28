import { PROJECT_KEY_RE } from '../../shared/projects.js';
import { STATUS_KEY_RE } from '../../shared/statuses.js';
import { DomainError } from '../errors.js';

export { PROJECT_KEY_RE, STATUS_KEY_RE };
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ITEM_REF_RE = /^([A-Za-z][A-Za-z0-9]{1,9})-([1-9]\d*)$/;

const MAX_PG_INT = 2_147_483_647;

export type ProjectIdentifier =
  | { readonly kind: 'id'; readonly value: string }
  | { readonly kind: 'key'; readonly value: string };

export type ItemIdentifier =
  | { readonly kind: 'id'; readonly value: string }
  | { readonly kind: 'ref'; readonly projectKey: string; readonly number: number };

export const parseProjectIdentifier = (raw: string): ProjectIdentifier => {
  const trimmed = raw.trim();
  if (UUID_RE.test(trimmed)) {
    return { kind: 'id', value: trimmed.toLowerCase() };
  }

  const upper = trimmed.toUpperCase();
  if (PROJECT_KEY_RE.test(upper)) {
    return { kind: 'key', value: upper };
  }

  throw new DomainError('not_found', 'Project not found', 404);
};

export const parseItemIdentifier = (raw: string): ItemIdentifier => {
  const trimmed = raw.trim();
  if (UUID_RE.test(trimmed)) {
    return { kind: 'id', value: trimmed.toLowerCase() };
  }

  const match = ITEM_REF_RE.exec(trimmed);
  if (match?.[1] && match[2]) {
    const number = Number(match[2]);
    if (Number.isSafeInteger(number) && number <= MAX_PG_INT) {
      return {
        kind: 'ref',
        projectKey: match[1].toUpperCase(),
        number,
      };
    }
  }

  throw new DomainError('not_found', 'Item not found', 404);
};
