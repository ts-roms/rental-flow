'use client';

import { FEATURES, type FeatureKey } from '@rentflow/types';
import { Alert, Button, Card, EmptyState } from '@rentflow/ui';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { TextLink } from '@/components/text-link';
import { useAuth, useSession } from '@/lib/auth';

const BILLING_HREF = '/app/billing';

/**
 * Whether the business's plan includes a feature. The API decides what is
 * allowed; this only keeps the screens from offering what it would refuse.
 */
export function useFeature(feature: FeatureKey): boolean {
  return useSession().features.includes(feature);
}

/** A line saying a feature is outside the plan, for a screen that still shows its records. */
export function PlanNotice({ feature, children }: { feature: FeatureKey; children?: ReactNode }) {
  const { can } = useAuth();
  return (
    <Alert variant="info" title={`${FEATURES[feature]} is not included in your plan`}>
      <p>
        {children}
        {children ? ' ' : null}
        {can('billing.read') ? (
          <TextLink href={BILLING_HREF}>View plans</TextLink>
        ) : (
          'Ask an owner or administrator about changing the plan.'
        )}
      </p>
    </Alert>
  );
}

/** Shows its children only when the plan includes the feature; otherwise says why not. */
export function RequireFeature({
  feature,
  children,
}: {
  feature: FeatureKey;
  children: ReactNode;
}) {
  const { can } = useAuth();
  const included = useFeature(feature);
  if (included) return children;
  return (
    <Card>
      <EmptyState
        icon={<Lock />}
        title={`${FEATURES[feature]} is not included in your plan`}
        description={
          can('billing.read')
            ? 'Change the plan to use it.'
            : 'Ask an owner or administrator about changing the plan.'
        }
        action={
          can('billing.read') && (
            <Button asChild variant="outline">
              <Link href={BILLING_HREF}>View plans</Link>
            </Button>
          )
        }
      />
    </Card>
  );
}
