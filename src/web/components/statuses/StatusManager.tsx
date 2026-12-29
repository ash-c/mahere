import { List, Text, VStack } from '@chakra-ui/react';
import { useEffect, useRef } from 'react';
import type { CreateStatusInput, Status, UpdateStatusInput } from '../../../shared/statuses.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { StatusCreateForm } from './StatusCreateForm.js';
import { StatusRow, type MoveDirection } from './StatusRow.js';
import { useStatusAction } from './useStatusAction.js';

export interface StatusManagerProps {
  statuses: Status[];
  canEdit: boolean;
  disabledReason?: string;
  onCreate: (input: CreateStatusInput) => Promise<unknown>;
  onUpdate: (status: string, input: UpdateStatusInput) => Promise<unknown>;
  onReorder: (statuses: string[]) => Promise<unknown>;
  onDelete: (status: string, reassignTo: string) => Promise<unknown>;
}

export const StatusManager = ({
  statuses,
  canEdit,
  disabledReason,
  onCreate,
  onUpdate,
  onReorder,
  onDelete,
}: StatusManagerProps) => {
  const listRef = useRef<HTMLUListElement>(null);
  const lastMove = useRef<{ key: string; direction: MoveDirection } | null>(null);
  const { errors, run } = useStatusAction();

  const sorted = [...statuses].sort((a, b) => a.position - b.position);
  const order = sorted.map((status) => status.key).join(',');

  // Reordering moves the row in the DOM, which drops keyboard focus from the button just used.
  useEffect(() => {
    const move = lastMove.current;
    lastMove.current = null;
    if (!move) {
      return;
    }
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(
      `[data-status-key="${move.key}"] [data-move]:not(:disabled)`,
    );
    const candidates = [...(buttons ?? [])];
    const target = candidates.find((button) => button.dataset.move === move.direction);
    (target ?? candidates[0])?.focus();
  }, [order]);

  const handleMove = async (index: number, direction: MoveDirection) => {
    const keys = sorted.map((status) => status.key);
    const [key] = keys.splice(index, 1);
    if (key === undefined) {
      return;
    }
    keys.splice(direction === 'up' ? index - 1 : index + 1, 0, key);
    await run(async () => {
      lastMove.current = { key, direction };
      try {
        await onReorder(keys);
      } catch (err) {
        lastMove.current = null;
        throw err;
      }
    });
  };

  return (
    <VStack align="stretch" gap={4} w="full">
      {disabledReason && <Text>{disabledReason}</Text>}
      {errors.length > 0 && <ErrorAlert messages={errors} />}
      <List.Root ref={listRef} variant="plain" gap={2} aria-label="Statuses">
        {sorted.map((status, index) => (
          <StatusRow
            key={status.key}
            status={status}
            others={sorted.filter((other) => other.key !== status.key)}
            isFirst={index === 0}
            isLast={index === sorted.length - 1}
            canEdit={canEdit}
            onMove={(direction) => void handleMove(index, direction)}
            onUpdate={onUpdate}
            onDelete={onDelete}
          />
        ))}
      </List.Root>
      <StatusCreateForm canEdit={canEdit} onCreate={onCreate} />
    </VStack>
  );
};
