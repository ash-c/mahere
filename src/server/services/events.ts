import type { DbExecutor } from '../db/executor.js';
import { itemEvents } from '../db/schema.js';

export const ITEM_EVENT_TYPES = [
  'project.created',
  'project.updated',
  'project.deleted',
  'project.statuses_customized',
  'status.created',
  'status.updated',
  'status.reordered',
  'status.deleted',
  'item.created',
  'item.updated',
  'item.status_changed',
  'item.deleted',
] as const;

export type ItemEventType = (typeof ITEM_EVENT_TYPES)[number];

export interface AppendEventInput {
  userId: string;
  projectId?: string | null;
  itemId?: string | null;
  type: ItemEventType;
  payload?: Record<string, unknown>;
}

export const appendEvent = async (tx: DbExecutor, input: AppendEventInput) => {
  const [row] = await tx
    .insert(itemEvents)
    .values({
      userId: input.userId,
      projectId: input.projectId ?? null,
      itemId: input.itemId ?? null,
      type: input.type,
      payload: input.payload ?? {},
    })
    .returning();

  return row;
};
