import type { Ref, TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { controlClasses } from './input';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return (
    <textarea
      rows={rows}
      className={cn(controlClasses, 'h-auto min-h-20 py-2', className)}
      {...props}
    />
  );
}
