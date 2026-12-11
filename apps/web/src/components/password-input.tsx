'use client';

import { cn, Input, type InputProps } from '@rentflow/ui';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';

/**
 * A password field with a button that shows or hides what was typed.
 *
 * The button's name leaves out the word "password" on purpose: the field is
 * found by its label, and a second control carrying that word would answer to
 * the same label.
 */
export function PasswordInput({ className, disabled, ...props }: Omit<InputProps, 'type'>) {
  const [shown, setShown] = useState(false);
  const label = shown ? 'Hide typed text' : 'Show typed text';
  return (
    <div className="relative">
      <Input
        {...props}
        disabled={disabled}
        type={shown ? 'text' : 'password'}
        className={cn('pr-10', className)}
      />
      <button
        type="button"
        aria-label={label}
        aria-pressed={shown}
        title={label}
        disabled={disabled}
        onClick={() => setShown((value) => !value)}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
      >
        {shown ? (
          <EyeOff aria-hidden="true" className="size-4" />
        ) : (
          <Eye aria-hidden="true" className="size-4" />
        )}
      </button>
    </div>
  );
}
