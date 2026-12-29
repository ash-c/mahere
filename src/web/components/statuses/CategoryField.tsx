import { Field, NativeSelect } from '@chakra-ui/react';
import {
  STATUS_CATEGORIES,
  statusCategorySchema,
  type StatusCategory,
} from '../../../shared/statuses.js';
import { CATEGORY_LABELS } from './categories.js';

export interface CategoryFieldProps {
  value: StatusCategory;
  onChange: (value: StatusCategory) => void;
  disabled?: boolean;
}

export const CategoryField = ({ value, onChange, disabled }: CategoryFieldProps) => (
  <Field.Root disabled={disabled}>
    <Field.Label>Category</Field.Label>
    <NativeSelect.Root disabled={disabled}>
      <NativeSelect.Field
        value={value}
        onChange={(event) => onChange(statusCategorySchema.parse(event.target.value))}
      >
        {STATUS_CATEGORIES.map((category) => (
          <option key={category} value={category}>
            {CATEGORY_LABELS[category]}
          </option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  </Field.Root>
);
