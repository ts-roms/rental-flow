import { Alert, Button, Skeleton, Spinner } from '@rentflow/ui';
import { errorMessage } from '@/lib/errors';

interface ErrorStateProps {
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
  /** What failed to load, completing "We could not load …". */
  subject: string;
}

export function ErrorState({ error, onRetry, retrying = false, subject }: ErrorStateProps) {
  return (
    <Alert variant="danger" title={`We could not load ${subject}`} className="m-5">
      <p>{errorMessage(error)}</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onRetry} disabled={retrying}>
        {retrying && <Spinner />}
        Retry
      </Button>
    </Alert>
  );
}

export function RowsSkeleton({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3 p-5">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-8 w-full" />
      ))}
    </div>
  );
}
