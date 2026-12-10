import { useId } from 'react';

const WIDTH = 120;
const HEIGHT = 44;
const PAD = 3;

/**
 * A small line of how a figure moved, with no axes. It carries no numbers of
 * its own, so `label` says in words what the line shows.
 */
export function Sparkline({
  values,
  colour,
  label,
  className,
}: {
  values: readonly number[];
  /** A CSS colour, such as `var(--chart-blue)`. */
  colour: string;
  label: string;
  className?: string;
}) {
  const gradientId = useId();
  if (values.length < 2) return null;
  const max = Math.max(...values, 0);
  const x = (index: number) => PAD + (index / (values.length - 1)) * (WIDTH - PAD * 2);
  // A flat line of zeros sits on the baseline rather than in the middle.
  const y = (value: number) => HEIGHT - PAD - (max === 0 ? 0 : (value / max) * (HEIGHT - PAD * 2));
  const line = values
    .map(
      (value, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(value).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH}
      height={HEIGHT}
      className={className}
    >
      <title>{label}</title>
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={colour} stopOpacity="0.22" />
          <stop offset="100%" stopColor={colour} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={`${line} L${x(values.length - 1)},${HEIGHT} L${x(0)},${HEIGHT} Z`}
        fill={`url(#${gradientId})`}
      />
      <path
        d={line}
        fill="none"
        stroke={colour}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
