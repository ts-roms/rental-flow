import { Button } from '@rentflow/ui';
import type { ReactNode } from 'react';
import { SubmitButton } from '@/components/submit-button';

/** The Cancel and submit buttons at the foot of a dialog form. */
export function FormFooter({
  pending,
  onCancel,
  destructive = false,
  disabled = false,
  children,
}: {
  pending: boolean;
  onCancel: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** The submit button's label. */
  children: ReactNode;
}) {
  return (
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
      <SubmitButton
        pending={pending}
        disabled={disabled}
        variant={destructive ? 'destructive' : 'primary'}
      >
        {children}
      </SubmitButton>
    </div>
  );
}
