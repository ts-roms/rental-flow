'use client';

import type { StorefrontChecklistItem, StorefrontSettings } from '@rentflow/types';
import { Alert, Badge, Button, Card, CardContent, ConfirmDialog, cn, useToast } from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  Circle,
  ExternalLink,
  Globe,
  Link2,
  ListChecks,
  Package,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { IconCardHeader } from '@/components/icon-card-header';
import { useFeature } from '@/components/plan-feature';
import { CopyButton } from '@/components/storefront-admin/copy-button';
import { Switch } from '@/components/storefront-admin/switch';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

/** Where each missing item is put right. */
const FIX_LINKS: Record<StorefrontChecklistItem['key'], { href: string; label: string }> = {
  products: { href: '/app/products', label: 'Products' },
  rates: { href: '/app/products', label: 'Products' },
  contact: { href: '/app/settings', label: 'Settings' },
  policies: { href: '/app/settings', label: 'Settings' },
  logo: { href: '/app/storefront?tab=pictures', label: 'Logo and banner' },
};

/** Everything the API needs to save the settings, with the site switched on or off. */
function withEnabled(settings: StorefrontSettings, enabled: boolean) {
  return {
    enabled,
    tagline: settings.tagline,
    about: settings.about,
    onlineBookingEnabled: settings.onlineBookingEnabled,
    onlineHoldMinutes: settings.onlineHoldMinutes,
    paymentInstructions: settings.paymentInstructions,
  };
}

export function StatusTab({
  settings,
  canManage,
}: {
  settings: StorefrontSettings;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const bookingInPlan = useFeature('online_booking');
  /** The state the site is about to be switched to, while the question is asked. */
  const [asking, setAsking] = useState<boolean | null>(null);

  // This screen is only rendered in the browser, after the settings have loaded.
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const address = `${origin}/${settings.slug}`;
  const missing = settings.checklist.filter((item) => item.required && !item.done);

  const change = useMutation({
    mutationFn: (enabled: boolean) => api.storefront.updateSettings(withEnabled(settings, enabled)),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.storefront.settings, saved);
      setAsking(null);
      toast({
        title: saved.enabled ? 'The public site is on' : 'The public site is off',
        description: saved.enabled ? address : 'Visitors now see that there is no site here.',
      });
    },
    onError: (error) => {
      // With no question open, the refusal has nowhere else to be shown.
      if (asking === null) {
        toast({
          variant: 'error',
          title: 'The public site was not changed',
          description: errorMessage(error),
        });
      }
    },
  });

  function request(enabled: boolean) {
    change.reset();
    // Switching on a site that is ready needs no question.
    if (enabled && missing.length === 0) change.mutate(true);
    else setAsking(enabled);
  }

  const done = settings.checklist.filter((item) => item.done).length;
  const total = settings.checklist.length;
  const bookingState = !bookingInPlan
    ? { value: 'Not in your plan', note: 'The site is for browsing only.', on: false }
    : settings.onlineBookingEnabled
      ? { value: 'On', note: 'Customers can book; your team confirms.', on: true }
      : { value: 'Off', note: 'The site is for browsing only.', on: false };

  return (
    <>
      <Card>
        <IconCardHeader
          icon={Globe}
          tone={settings.enabled ? 'success' : 'muted'}
          title={
            <span className="flex flex-wrap items-center gap-2">
              Public site
              {settings.enabled ? <Badge variant="success">On</Badge> : <Badge>Off</Badge>}
            </span>
          }
          description={
            settings.enabled
              ? 'Anyone with the address can see your products and prices.'
              : 'Nobody can see the site. Its address answers as if there were nothing there.'
          }
          aside={
            <Switch
              label="Public site"
              checked={settings.enabled}
              disabled={!canManage || change.isPending}
              onChange={request}
            />
          }
        />
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 p-3">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Address
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
                <Link2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <code className="min-w-0 break-all text-sm font-medium">{address}</code>
              </span>
              <span className="flex flex-wrap gap-2">
                <CopyButton value={address} subject="the address" />
                <Button asChild variant="outline" size="sm">
                  <a href={address} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden="true" />
                    Open
                    <span className="sr-only"> the public site in a new tab</span>
                  </a>
                </Button>
              </span>
            </div>
            {!settings.enabled && (
              <p className="text-xs text-muted-foreground">
                While the site is off, opening the address shows a &ldquo;not found&rdquo; page.
              </p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-xl border border-border p-3">
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
              >
                <Package className="size-4" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-xs text-muted-foreground">Products customers can see</span>
                <span className="text-lg font-semibold tabular-nums">
                  {settings.visibleProducts.toLocaleString()}
                </span>
                <span className="text-xs text-muted-foreground">Published, with a rate</span>
              </span>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-border p-3">
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-9 shrink-0 items-center justify-center rounded-lg',
                  bookingState.on ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground',
                )}
              >
                <CalendarCheck className="size-4" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-xs text-muted-foreground">Online booking</span>
                <span className="text-lg font-semibold">{bookingState.value}</span>
                <span className="text-xs text-muted-foreground">{bookingState.note}</span>
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <IconCardHeader
          icon={ListChecks}
          title="Before you open"
          description="What the site needs to work well. Items marked required are needed to take bookings."
          aside={
            <div className="flex w-full flex-col gap-1.5 sm:w-48">
              <span className="text-sm font-medium tabular-nums sm:text-right">
                {done} of {total} done
              </span>
              <div
                role="progressbar"
                aria-label="Checklist done"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={done}
                className="h-2 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    'h-full rounded-full',
                    missing.length > 0 ? 'bg-warning' : 'bg-success',
                  )}
                  style={{ width: `${total === 0 ? 0 : (done / total) * 100}%` }}
                />
              </div>
            </div>
          }
        />
        <CardContent>
          <ul className="flex flex-col gap-2">
            {settings.checklist.map((item) => (
              <li
                key={item.key}
                className={cn(
                  'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm',
                  item.done
                    ? 'border-border'
                    : item.required
                      ? 'border-warning/40 bg-warning/5'
                      : 'border-dashed border-border',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex size-7 shrink-0 items-center justify-center rounded-full',
                    item.done ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {item.done ? <Check className="size-4" /> : <Circle className="size-3.5" />}
                </span>
                <span className={cn('min-w-40 flex-1', item.done && 'text-muted-foreground')}>
                  <span className="sr-only">{item.done ? 'Done: ' : 'Not done: '}</span>
                  {item.label}
                </span>
                {item.required && (
                  <Badge variant={item.done ? 'neutral' : 'warning'}>Required</Badge>
                )}
                {!item.done && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={FIX_LINKS[item.key].href}>
                      Go to {FIX_LINKS[item.key].label}
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {settings.enabled && missing.length > 0 && (
        <Alert variant="warning" title="The site is on, but it is not ready to take bookings">
          Still missing: {missing.map((item) => item.label).join('; ')}.
        </Alert>
      )}

      <ConfirmDialog
        open={asking !== null}
        destructive={asking === false}
        title={asking ? 'Turn the site on before it is ready?' : 'Turn the public site off?'}
        description={
          asking ? (
            <>
              Customers will be able to open the site, but it cannot take bookings properly yet.
              Still missing: {missing.map((item) => item.label).join('; ')}.
            </>
          ) : (
            'Customers will no longer be able to browse, book, or follow their bookings online. Bookings already made are kept, and you can turn the site on again at any time.'
          )
        }
        confirmLabel={asking ? 'Turn on anyway' : 'Turn off'}
        pending={change.isPending}
        error={change.isError ? errorMessage(change.error) : undefined}
        onCancel={() => {
          setAsking(null);
          change.reset();
        }}
        onConfirm={() => {
          if (asking !== null) change.mutate(asking);
        }}
      />
    </>
  );
}
