import { ApiError } from '@rentflow/sdk';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/** The message to show a person for any thrown value. Only API messages are written for users. */
export function errorMessage(error: unknown, fallback: string = GENERIC_MESSAGE): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function hasErrorCode(error: unknown, code: string): error is ApiError {
  return error instanceof ApiError && error.code === code;
}

/** Copies field-level API errors onto the matching form fields. Returns true when at least one was placed. */
function applyFieldErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): boolean {
  if (!(error instanceof ApiError)) return false;
  let applied = false;
  for (const detail of error.details) {
    const field = fields.find((name) => name === detail.path);
    if (!field) continue;
    setError(field, { type: 'server', message: detail.message });
    applied = true;
  }
  return applied;
}

interface FormErrorOptions<T extends FieldValues> {
  /** Fields that `details[].path` from the API may name. */
  fields?: readonly Path<T>[];
  /** Error codes that belong to one field rather than the whole form. */
  codes?: Readonly<Record<string, Path<T>>>;
}

/** Puts a failed submission's error on the field it concerns, or on the form as a whole. */
export function reportFormError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  { fields = [], codes = {} }: FormErrorOptions<T> = {},
): void {
  const field = error instanceof ApiError ? codes[error.code] : undefined;
  if (field) {
    setError(field, { type: 'server', message: errorMessage(error) }, { shouldFocus: true });
    return;
  }
  if (applyFieldErrors(error, setError, fields)) return;
  setError('root', { type: 'server', message: errorMessage(error) });
}

/**
 * The message for a field that must hold a number. An empty or non-numeric
 * entry fails the type check, whose built-in wording is not meant for people.
 */
export function numberFieldMessage(
  error: { type?: string | number; message?: string } | undefined,
  fallback = 'Enter a whole number',
): string | undefined {
  if (!error) return undefined;
  return error.type === 'invalid_type' ? fallback : error.message;
}
