import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '../lib/cn';

/**
 * The look every text box, dropdown and text area shares: a softly tinted
 * field that turns to the card colour, with a ring, when it has the focus.
 */
export const controlClasses = [
  'h-9 w-full rounded-lg border border-foreground/15 bg-muted/40 px-3 text-sm text-foreground',
  'transition-[background-color,border-color,box-shadow] placeholder:text-muted-foreground/70',
  'hover:border-foreground/30',
  'focus-visible:border-ring focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/15',
  'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 disabled:hover:border-foreground/15',
  'aria-invalid:border-destructive aria-invalid:bg-destructive/5 aria-invalid:hover:border-destructive aria-invalid:focus-visible:ring-destructive/20',
  // The button of a file input, so it reads as part of the field.
  'file:mr-3 file:h-full file:cursor-pointer file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
].join(' ');

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  ref?: Ref<HTMLInputElement>;
}

export function Input({ className, type = 'text', ...props }: InputProps) {
  return <input type={type} className={cn(controlClasses, className)} {...props} />;
}
