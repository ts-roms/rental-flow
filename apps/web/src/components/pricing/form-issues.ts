import { ApiError } from '@rentflow/sdk';

/** One message per field, keyed by its dot-separated path such as "tiers.0.amount". */
export type FieldErrors = Readonly<Record<string, string>>;

interface Issue {
  path: readonly PropertyKey[];
  message: string;
  code?: string;
  minimum?: unknown;
  maximum?: unknown;
}

/** Removes a leading path segment such as "values." so paths match the form's own field names. */
function strip(path: string, prefix: string): string {
  return prefix && path.startsWith(`${prefix}.`) ? path.slice(prefix.length + 1) : path;
}

interface IssueOptions {
  /** A leading path segment to drop, such as "values". */
  prefix?: string;
  /** How to write a limit of the field at this path. Defaults to the plain number. */
  formatLimit?: (path: string, limit: number) => string;
}

/**
 * Field messages from a failed schema check. Messages the schema wrote itself
 * are kept; the library's own wording for a wrong type or a number out of
 * range is not meant for people, so those are reworded.
 */
export function issueErrors(
  issues: readonly Issue[],
  { prefix = '', formatLimit = (_path, limit) => limit.toLocaleString() }: IssueOptions = {},
): FieldErrors {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const path = strip(issue.path.map(String).join('.'), prefix);
    let message = issue.message;
    if (issue.code === 'invalid_type') message = 'Enter a whole number';
    else if (message.startsWith('Too small') && typeof issue.minimum === 'number') {
      message = `Must be at least ${formatLimit(path, issue.minimum)}`;
    } else if (message.startsWith('Too big') && typeof issue.maximum === 'number') {
      message = `Must be ${formatLimit(path, issue.maximum)} or less`;
    }
    errors[path] ??= message;
  }
  return errors;
}

/** Field messages the API sent back with a refused request. Empty when there were none. */
export function apiFieldErrors(error: unknown, prefix = ''): FieldErrors {
  const errors: Record<string, string> = {};
  if (!(error instanceof ApiError)) return errors;
  for (const detail of error.details) {
    if (!detail.path) continue;
    errors[strip(detail.path, prefix)] ??= detail.message;
  }
  return errors;
}

/** A whole number typed into a text or number input. Empty is null; anything else is NaN. */
export function wholeNumber(text: string): number | null {
  const value = text.trim();
  if (value === '') return null;
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}
