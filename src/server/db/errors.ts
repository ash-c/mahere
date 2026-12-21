interface PgErrorLike {
  code?: unknown;
  constraint?: unknown;
  cause?: unknown;
}

const isRecord = (value: unknown): value is PgErrorLike =>
  typeof value === 'object' && value !== null;

const matchesUniqueViolation = (value: unknown, constraintName?: string): boolean => {
  if (!isRecord(value) || value.code !== '23505') {
    return false;
  }
  return constraintName === undefined || value.constraint === constraintName;
};

export const isUniqueViolation = (err: unknown, constraintName?: string): boolean => {
  if (matchesUniqueViolation(err, constraintName)) {
    return true;
  }
  if (isRecord(err) && matchesUniqueViolation(err.cause, constraintName)) {
    return true;
  }
  return false;
};
