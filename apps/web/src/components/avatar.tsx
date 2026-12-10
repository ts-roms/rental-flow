import { cn } from '@rentflow/ui';

const TONES = [
  'bg-primary/10 text-primary',
  'bg-accent/10 text-accent',
  'bg-success/10 text-success',
  'bg-warning/15 text-warning',
] as const;

/** Up to two initials of a name: "Maria Santos" → "MS", "Sunrise" → "SU". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return (words[0] ?? '').slice(0, 2).toUpperCase();
  return `${words[0]?.[0] ?? ''}${words[words.length - 1]?.[0] ?? ''}`.toUpperCase();
}

/** The same name always gets the same tint. */
function toneOf(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length] ?? TONES[0];
}

/** Initials in a circle. Decorative: the name is always written beside it. */
export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        size === 'sm' ? 'size-7 text-[0.6875rem]' : 'size-9 text-xs',
        toneOf(name),
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
