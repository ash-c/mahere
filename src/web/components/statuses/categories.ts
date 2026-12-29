import type { StatusCategory } from '../../../shared/statuses.js';

export const CATEGORY_LABELS: Record<StatusCategory, string> = {
  backlog: 'Backlog',
  unstarted: 'Unstarted',
  started: 'Started',
  done: 'Done',
  cancelled: 'Cancelled',
};

export const CATEGORY_PALETTES: Record<StatusCategory, string> = {
  backlog: 'gray',
  unstarted: 'blue',
  started: 'orange',
  done: 'green',
  cancelled: 'red',
};
