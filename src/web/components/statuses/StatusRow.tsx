import { Badge, Box, Button, HStack, IconButton, Text } from '@chakra-ui/react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Status, UpdateStatusInput } from '../../../shared/statuses.js';
import { CATEGORY_LABELS, CATEGORY_PALETTES } from './categories.js';
import { StatusDeleteDialog } from './StatusDeleteDialog.js';
import { StatusEditForm } from './StatusEditForm.js';

export type MoveDirection = 'up' | 'down';

export interface StatusRowProps {
  status: Status;
  others: Status[];
  isFirst: boolean;
  isLast: boolean;
  canEdit: boolean;
  onMove: (direction: MoveDirection) => void;
  onUpdate: (status: string, input: UpdateStatusInput) => Promise<unknown>;
  onDelete: (status: string, reassignTo: string) => Promise<unknown>;
}

export const StatusRow = ({
  status,
  others,
  isFirst,
  isLast,
  canEdit,
  onMove,
  onUpdate,
  onDelete,
}: StatusRowProps) => {
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const [isEditing, setIsEditing] = useState(false);

  const handleEditClose = () => {
    flushSync(() => setIsEditing(false));
    editButtonRef.current?.focus();
  };

  return (
    <Box as="li" borderWidth="1px" borderRadius="md" p={3} data-status-key={status.key}>
      {isEditing && canEdit ? (
        <StatusEditForm status={status} onUpdate={onUpdate} onClose={handleEditClose} />
      ) : (
        <HStack justify="space-between" wrap="wrap" gap={3}>
          <HStack gap={3}>
            <Text fontWeight="medium">{status.name}</Text>
            <Badge colorPalette={CATEGORY_PALETTES[status.category]}>
              {CATEGORY_LABELS[status.category]}
            </Badge>
          </HStack>
          <HStack gap={2}>
            <IconButton
              size="xs"
              variant="outline"
              aria-label={`Move ${status.name} up`}
              data-move="up"
              disabled={!canEdit || isFirst}
              onClick={() => onMove('up')}
            >
              ↑
            </IconButton>
            <IconButton
              size="xs"
              variant="outline"
              aria-label={`Move ${status.name} down`}
              data-move="down"
              disabled={!canEdit || isLast}
              onClick={() => onMove('down')}
            >
              ↓
            </IconButton>
            <Button
              ref={editButtonRef}
              size="xs"
              variant="outline"
              aria-label={`Edit ${status.name}`}
              disabled={!canEdit}
              onClick={() => setIsEditing(true)}
            >
              Edit
            </Button>
            <StatusDeleteDialog
              status={status}
              others={others}
              disabled={!canEdit || others.length === 0}
              onDelete={onDelete}
            />
          </HStack>
        </HStack>
      )}
    </Box>
  );
};
