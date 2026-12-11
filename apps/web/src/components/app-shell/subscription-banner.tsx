'use client';

import { Alert } from '@rentflow/ui';
import Link from 'next/link';
import { LicenceBanner } from '@/components/licence/licence-banner';
import { useAuth } from '@/lib/auth';

/**
 * Tells everyone in the business when its subscription needs attention - or,
 * on a self-hosted installation, when the installation's licence does.
 */
export function SubscriptionBanner() {
  const { session, can } = useAuth();
  const status = session?.subscriptionStatus;
  if (session?.deployment.mode === 'onprem') return <LicenceBanner />;
  const billingLink = can('billing.read') && (
    <p className="mt-1">
      <Link
        href="/app/billing"
        className="rounded font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Go to billing
      </Link>
    </p>
  );

  if (status === 'PAST_DUE') {
    return (
      <Alert variant="warning" title="A subscription payment is overdue">
        {billingLink}
      </Alert>
    );
  }
  if (status === 'EXPIRED' || status === 'CANCELLED') {
    return (
      <Alert
        variant="danger"
        // A standing notice, not a new failure, so it is announced politely.
        role="status"
        title="The subscription has ended. Changes are disabled until it is renewed."
      >
        {billingLink}
      </Alert>
    );
  }
  return null;
}
