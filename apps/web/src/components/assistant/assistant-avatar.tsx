import { cn } from '@rentflow/ui';
import { Sparkles } from 'lucide-react';

/** The assistant's mark, beside its answers and in its headings. */
export function AssistantAvatar({
  size = 'md',
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[color-mix(in_oklab,var(--primary),#ec4899_45%)] text-primary-foreground shadow-sm',
        size === 'sm' && 'size-7 rounded-lg [&_svg]:size-3.5',
        size === 'md' && 'size-9 [&_svg]:size-4',
        size === 'lg' && 'size-14 rounded-2xl [&_svg]:size-7',
        className,
      )}
    >
      <Sparkles />
    </span>
  );
}
