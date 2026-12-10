import { ApiError } from '@rentflow/sdk';

/** Progress goes to standard output. Passwords and environment values are never written. */
export const say = (line = ''): void => {
  process.stdout.write(`${line}\n`);
};

export const warn = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

/** Something the seed chose not to do, or could not do, reported at the end. */
const notes: string[] = [];
export const note = (line: string): void => {
  notes.push(line);
};
export const allNotes = (): readonly string[] => notes;

/** A failure that is the user's to act on, shown without a stack trace. */
export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedError';
  }
}

/** What an API refusal said, in one line. Request bodies are never included. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const details = error.details
      .map((detail) => (detail.path ? `${detail.path}: ${detail.message}` : detail.message))
      .join('; ');
    return `${error.status} ${error.code}: ${error.message}${details ? ` (${details})` : ''}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Runs one step and, when it fails, says which step it was. */
export async function step<T>(label: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SeedError) throw error;
    throw new SeedError(`${label} failed: ${describeError(error)}`);
  }
}
