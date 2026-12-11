'use client';

import type { StorefrontChecklistItem, StorefrontSettings } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useFeature } from '@/components/plan-feature';
import { CopyButton } from '@/components/storefront-admin/copy-button';
import { Switch } from '@/components/storefront-admin/switch';
import { TextLink } from '@/components/text-link';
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

  return (
    <>
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex flex-wrap items-center gap-2">
              Public site
              {settings.enabled ? <Badge variant="success">On</Badge> : <Badge>Off</Badge>}
            </CardTitle>
            <CardDescription>
              {settings.enabled
                ? 'Anyone with the address can see your products and prices.'
                : 'Nobody can see the site. Its address answers as if there were nothing there.'}
            </CardDescription>
          </div>
          <Switch
            label="Public site"
            checked={settings.enabled}
            disabled={!canManage || change.isPending}
            onChange={request}
          />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Address</span>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 break-all rounded-md border border-border bg-muted px-2.5 py-1.5 text-sm">
                {address}
              </code>
              <CopyButton value={address} subject="the address" />
              <Button asChild variant="outline" size="sm">
                <a href={address} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden="true" />
                  Open
                  <span className="sr-only"> the public site in a new tab</span>
                </a>
              </Button>
            </div>
            {!settings.enabled && (
              <p className="text-xs text-muted-foreground">
                While the site is off, opening the address shows a &ldquo;not found&rdquo; page.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            <span>
              <span className="font-semibold tabular-nums">
                {settings.visibleProducts.toLocaleString()}
              </span>{' '}
              <span className="text-muted-foreground">
                {settings.visibleProducts === 1 ? 'product' : 'products'} customers can see
                (published, with a rate)
              </span>
            </span>
            <span className="text-muted-foreground">
              Online booking is{' '}
              <span className="font-medium text-foreground">
                {!bookingInPlan
                  ? 'not included in your plan: the site is for browsing only'
                  : settings.onlineBookingEnabled
                    ? 'on'
                    : 'off: the site is for browsing only'}
              </span>
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Before you open</CardTitle>
          <CardDescription>
            What the site needs to work well. Items marked required are needed to take bookings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border">
            {settings.checklist.map((item) => (
              <li
                key={item.key}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm first:pt-0 last:pb-0"
              >
                {item.done ? (
                  <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
                ) : (
                  <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="sr-only">{item.done ? 'Done: ' : 'Not done: '}</span>
                  {item.label}
                </span>
                {item.required && !item.done && <Badge variant="warning">Required</Badge>}
                {item.required && item.done && <Badge>Required</Badge>}
                {!item.done && (
                  <TextLink href={FIX_LINKS[item.key].href}>
                    Go to {FIX_LINKS[item.key].label}
                  </TextLink>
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
