'use client';

import { Button, useToast } from '@rentflow/ui';
import { Copy } from 'lucide-react';

/** Copies a value to the clipboard and says so. `subject` names the value: "the address". */
export function CopyButton({ value, subject }: { value: string; subject: string }) {
  const { toast } = useToast();

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: 'Copied', description: value });
    } catch {
      toast({
        variant: 'error',
        title: 'Could not copy',
        description: `The browser did not allow it. Select ${subject} and copy it by hand.`,
      });
    }
  }

  return (
    <Button variant="outline" size="sm" aria-label={`Copy ${subject}`} onClick={() => void copy()}>
      <Copy aria-hidden="true" />
      Copy
    </Button>
  );
}
