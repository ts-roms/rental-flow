import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
  {
    variants: {
      variant: {
        neutral: 'bg-muted text-muted-foreground ring-1 ring-inset ring-border',
        success: 'bg-success/10 text-success ring-1 ring-inset ring-success/20',
        warning: 'bg-warning/15 text-warning ring-1 ring-inset ring-warning/25',
        danger: 'bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/20',
        info: 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/20',
        /** Finished rather than good or bad. */
        accent: 'bg-accent/10 text-accent ring-1 ring-inset ring-accent/20',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
