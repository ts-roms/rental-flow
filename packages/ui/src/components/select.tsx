import type { Ref, SelectHTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { controlClasses } from './input';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  ref?: Ref<HTMLSelectElement>;
}

/** A native select, so it keeps platform keyboard and screen-reader behaviour. */
export function Select({ className, ...props }: SelectProps) {
  return <select className={cn(controlClasses, 'pr-8', className)} {...props} />;
}
