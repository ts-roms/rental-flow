'use client';

import type { LicenceNotice } from '@rentflow/types';
import { Alert } from '@rentflow/ui';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';

export const LICENCE_HREF = '/admin/licence';

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

/** What the notice says, and how loudly. Null when there is nothing to say. */
export function licenceNoticeText(
  notice: LicenceNotice,
  timezone: string | undefined,
): { variant: 'info' | 'warning' | 'danger'; title: string } | null {
  const expires = notice.expiresAt ? formatDate(notice.expiresAt, timezone) : null;
  switch (notice.state) {
    case 'VALID':
      return null;
    case 'EXPIRING':
      return {
        variant: notice.daysRemaining !== null && notice.daysRemaining <= 7 ? 'warning' : 'info',
        title: `The RentFlow licence expires on ${expires}, in ${days(notice.daysRemaining ?? 0)}.`,
      };
    case 'GRACE':
      return {
        variant: 'warning',
        title: `The RentFlow licence expired on ${expires}. Changes will be disabled in ${days(notice.graceDaysRemaining)} unless a new licence is installed.`,
      };
    case 'EXPIRED':
      return {
        variant: 'danger',
        title: `The RentFlow licence expired on ${expires}. Changes are disabled until a new licence is installed.`,
      };
    case 'NOT_YET_VALID':
      return {
        variant: 'danger',
        title: 'The RentFlow licence has not started yet. Changes are disabled until it does.',
      };
    case 'MISSING':
      return {
        variant: 'danger',
        title: 'No RentFlow licence is installed. Changes are disabled until one is.',
      };
    default:
      return {
        variant: 'danger',
        title:
          'The installed RentFlow licence is not valid. Changes are disabled until a valid licence is installed.',
      };
  }
}

/**
 * Tells people on a self-hosted installation when its licence needs
 * attention. Everyone sees it once work is, or is about to be, affected; an
 * approaching expiry is shown only to those who can do something about it.
 */
export function LicenceBanner() {
  const { session, can } = useAuth();
  const notice = session?.deployment.licence;
  if (!session || !notice) return null;

  const isAdmin = session.user.isPlatformAdmin;
  if (notice.state === 'EXPIRING' && !isAdmin && !can('billing.read')) return null;
  const text = licenceNoticeText(notice, session.tenant?.timezone);
  if (!text) return null;

  return (
    // A standing notice, not a new failure, so it is announced politely.
    <Alert variant={text.variant} role="status" title={text.title}>
      <p className="mt-1">
        {isAdmin ? (
          <Link
            href={LICENCE_HREF}
            className="rounded font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Go to the licence
          </Link>
        ) : (
          'Ask the administrator of this installation to install a new licence.'
        )}
      </p>
    </Alert>
  );
}
