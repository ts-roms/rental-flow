import type { ReactNode } from 'react';

export interface DonutPart {
  key: string;
  label: string;
  value: number;
  /** A CSS colour, such as `var(--chart-cat-1)`. */
  colour: string;
}

const SIZE = 120;
const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The slice of surface left between two parts, along the ring. */
const GAP = 2.5;

/**
 * One whole split into parts, drawn as a ring with something written in its
 * centre. The parts are read out in `label`; a legend beside the ring names
 * them for everyone else, so colour is never the only way to tell them apart.
 */
export function Donut({
  parts,
  label,
  thickness = 16,
  children,
  className,
}: {
  parts: readonly DonutPart[];
  /** Names the whole, for assistive technology: "Bookings by category". */
  label: string;
  thickness?: number;
  /** Written in the centre of the ring. */
  children?: ReactNode;
  className?: string;
}) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const shown = parts.filter((part) => part.value > 0);
  const gap = shown.length > 1 ? GAP : 0;
  const arcs = shown.map((part, index) => {
    const before = shown.slice(0, index).reduce((sum, earlier) => sum + earlier.value, 0);
    return {
      part,
      offset: (before / total) * CIRCUMFERENCE,
      length: Math.max((part.value / total) * CIRCUMFERENCE - gap, 0.5),
    };
  });

  return (
    <div className={className} style={{ position: 'relative', aspectRatio: '1' }}>
      <svg
        role="img"
        aria-label={`${label}: ${parts
          .map((part) => `${part.label} ${part.value.toLocaleString()}`)
          .join(', ')}`}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="size-full -rotate-90"
      >
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="var(--muted)"
          strokeWidth={thickness}
        />
        {arcs.map(({ part, offset, length }) => (
          <circle
            key={part.key}
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={part.colour}
            strokeWidth={thickness}
            strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
            strokeDashoffset={-offset}
          >
            <title>
              {`${part.label}: ${part.value.toLocaleString()} (${Math.round((part.value / total) * 100)}%)`}
            </title>
          </circle>
        ))}
      </svg>
      {children && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {children}
        </div>
      )}
    </div>
  );
}
