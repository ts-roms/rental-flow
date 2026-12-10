import {
  CONTRACT_STATUS_LABELS,
  RENTAL_STATUS_LABELS,
  type AssetCondition,
  type ContractStatus,
  type DamageSeverity,
  type InspectionResult,
  type Readings,
  type RentalStatus,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';

type Variant = NonNullable<BadgeProps['variant']>;

/** "Overdue" takes the place of "Out" while a rental is past its due time. */
export function RentalStatusBadge({ status, overdue }: { status: RentalStatus; overdue: boolean }) {
  if (overdue) return <Badge variant="danger">Overdue</Badge>;
  return (
    <Badge variant={status === 'ACTIVE' ? 'info' : 'neutral'}>{RENTAL_STATUS_LABELS[status]}</Badge>
  );
}

const CONTRACT_STATUS_VARIANTS: Record<ContractStatus, Variant> = {
  ISSUED: 'warning',
  ACKNOWLEDGED: 'success',
  VOID: 'neutral',
};

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  return <Badge variant={CONTRACT_STATUS_VARIANTS[status]}>{CONTRACT_STATUS_LABELS[status]}</Badge>;
}

export const INSPECTION_RESULT_VARIANTS: Record<InspectionResult, Variant> = {
  OK: 'success',
  ISSUE: 'danger',
  NOT_APPLICABLE: 'neutral',
};

export const DAMAGE_SEVERITY_VARIANTS: Record<DamageSeverity, Variant> = {
  MINOR: 'neutral',
  MODERATE: 'warning',
  MAJOR: 'danger',
  TOTAL_LOSS: 'danger',
};

export const CONDITIONS: readonly AssetCondition[] = [
  'NEW',
  'EXCELLENT',
  'GOOD',
  'FAIR',
  'POOR',
  'DAMAGED',
];

/** What was noted about a unit, as short phrases. Empty when nothing was. */
export function readingParts(readings: Readings | null): string[] {
  if (!readings) return [];
  const parts: string[] = [];
  if (readings.odometer !== undefined) {
    parts.push(`Odometer ${readings.odometer.toLocaleString()}`);
  }
  if (readings.fuelPercent !== undefined) parts.push(`Fuel ${readings.fuelPercent}%`);
  if (readings.accessories?.length) parts.push(`With ${readings.accessories.join(', ')}`);
  if (readings.notes) parts.push(readings.notes);
  return parts;
}
