'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PortalSession, StoreProductDetail } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  Field,
  Skeleton,
  Textarea,
} from '@rentflow/ui';
import { onlineBookingSchema } from '@rentflow/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { formatPeriod, TimezoneNote } from '@/components/bookings/labels';
import { ErrorState } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { parseSelection, selectionQuery, type StoreSelection } from '@/lib/store';
import { portalKeys, storeKeys } from '@/lib/store-keys';
import { useSignedInPortal } from './account-shell';
import { ContactInstead, QuotePanel } from './booking-panel';
import { bookingBlocker, JoinForm, VerifyEmailPrompt } from './portal-session';
import { useStore } from './store-context';
import { StoreImage } from './store-image';
import { PageHeading, toneOf } from './store-ui';
import { useStoreQuote, type OfferRequest } from './use-offer';

function Loading() {
  return (
    <div role="status" aria-label="Loading checkout" className="flex flex-col gap-6">
      <Skeleton className="h-9 w-48" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-8">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-56 w-full rounded-2xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
        <Skeleton className="order-first h-80 w-full rounded-2xl lg:order-none" />
      </div>
    </div>
  );
}

function Policies() {
  const { info } = useStore();
  const policies = [
    { title: 'Booking policy', text: info.bookingPolicy },
    { title: 'Rental policy', text: info.rentalPolicy },
    { title: 'Cancellation policy', text: info.cancellationPolicy },
  ];
  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg font-bold">Policies</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {policies.map((policy) => (
          <section key={policy.title} aria-label={policy.title} className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold">{policy.title}</h3>
            <p className="max-h-40 overflow-y-auto whitespace-pre-line break-words rounded-lg bg-muted/50 px-3 py-2 text-sm leading-relaxed text-muted-foreground">
              {policy.text || `${info.name} has not written one.`}
            </p>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function BookingForm({
  selection,
  product,
  session,
}: {
  selection: StoreSelection;
  product: StoreProductDetail;
  session: PortalSession;
}) {
  const { slug, info, href } = useStore();
  const router = useRouter();
  const queryClient = useQueryClient();
  const acceptId = useId();
  const branch = product.branches.find((item) => item.id === selection.branchId);
  const timezone = branch?.timezone ?? info.timezone;
  const blocker = bookingBlocker(session);

  const request: OfferRequest = useMemo(
    () => ({
      productId: product.id,
      variantId: selection.variantId,
      branchId: selection.branchId,
      startsAt: selection.startsAt,
      endsAt: selection.endsAt,
      quantity: selection.quantity,
      addOns: selection.addOns,
      discountCode: selection.discountCode,
    }),
    [product.id, selection],
  );
  // The price is asked again for this customer, so pricing agreed with them applies.
  // Without a customer record yet, it is the price any visitor sees.
  const quote = useStoreQuote(slug, request, { asCustomer: session.customer !== null });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm({
    resolver: zodResolver(onlineBookingSchema),
    defaultValues: {
      branchId: selection.branchId,
      startsAt: selection.startsAt,
      endsAt: selection.endsAt,
      items: [
        {
          productId: product.id,
          variantId: selection.variantId,
          quantity: selection.quantity,
          addOns: selection.addOns,
        },
      ],
      discountCode: selection.discountCode,
      customerNote: '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const booking = await api.portal(slug).bookings.create(values);
      queryClient.setQueryData(portalKeys.booking(slug, booking.id), booking);
      void queryClient.invalidateQueries({ queryKey: portalKeys.all(slug) });
      void queryClient.invalidateQueries({ queryKey: storeKeys.availabilityAll(slug) });
      router.replace(href(`/account/bookings/${booking.id}?booked=1`));
    } catch (error) {
      // An error on the form keeps it from counting as sent, so it can be submitted again.
      reportFormError(error, setError, { fields: ['customerNote', 'acceptPolicies'] });
    }
  });

  const changeHref = href(`/products/${product.slug}?${selectionQuery(selection)}`);
  const variant = product.variants.find((item) => item.id === selection.variantId);
  const priced = quote.data !== undefined && quote.data.issues.length === 0;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-8">
      <div className="flex min-w-0 flex-col gap-6">
        {blocker === 'join' ? (
          <Card className="rounded-2xl">
            <CardContent className="pt-5">
              <JoinForm />
            </CardContent>
          </Card>
        ) : blocker === 'verify' ? (
          <VerifyEmailPrompt session={session} />
        ) : blocker === 'reason' ? (
          info.onlineBooking ? (
            <Alert variant="warning" title="You cannot book right now">
              {session.cannotBookReason}
            </Alert>
          ) : (
            <ContactInstead title="This business does not take bookings online." />
          )
        ) : (
          <>
            <Policies />
            <form onSubmit={onSubmit} noValidate>
              <Card className="rounded-2xl">
                <CardHeader>
                  <CardTitle className="text-lg font-bold">Confirm</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
                  <Field
                    label="Note for the business (optional)"
                    hint="Anything they should know, such as a pick-up time or a special request."
                    error={errors.customerNote?.message}
                  >
                    {(control) => (
                      <Textarea
                        rows={3}
                        maxLength={1000}
                        {...control}
                        {...register('customerNote')}
                      />
                    )}
                  </Field>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        id={acceptId}
                        className="mt-0.5"
                        aria-invalid={Boolean(errors.acceptPolicies)}
                        aria-describedby={errors.acceptPolicies ? `${acceptId}-error` : undefined}
                        {...register('acceptPolicies')}
                      />
                      <label htmlFor={acceptId} className="text-sm">
                        I have read and accept the booking, rental and cancellation policies of{' '}
                        {info.name}.
                      </label>
                    </div>
                    {errors.acceptPolicies?.message && (
                      <p id={`${acceptId}-error`} className="text-xs font-medium text-destructive">
                        {errors.acceptPolicies.message}
                      </p>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Your booking is sent to {info.name} to confirm. The units are held for you while
                    you wait. Nothing is charged on this page.
                  </p>
                  <div>
                    <SubmitButton
                      size="lg"
                      className="h-11 w-full text-base sm:w-auto"
                      pending={isSubmitting || isSubmitSuccessful}
                      disabled={!priced}
                    >
                      Send booking
                    </SubmitButton>
                  </div>
                </CardContent>
              </Card>
            </form>
          </>
        )}
      </div>

      {/* What is being booked: first on a phone, alongside on a wide screen. */}
      <Card className="order-first min-w-0 rounded-2xl shadow-raised lg:sticky lg:top-24 lg:order-none lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto scrollbar-thin">
        <CardHeader className="border-b border-border">
          <CardTitle className="text-lg font-bold">Your booking</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 pt-5">
          <div className="flex items-start gap-4">
            <StoreImage
              path={product.imagePath}
              alt=""
              ratio="aspect-square"
              tone={toneOf(product.category.id)}
              className="w-20 shrink-0 rounded-xl"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                {product.category.name}
              </p>
              <p className="break-words font-semibold leading-snug">
                {selection.quantity > 1 ? `${selection.quantity.toLocaleString()} × ` : ''}
                {product.name}
                {variant ? ` (${variant.name})` : ''}
              </p>
            </div>
          </div>
          <div>
            <DetailList>
              <Detail label="Branch">{branch?.name ?? '—'}</Detail>
              <Detail label="When">
                {formatPeriod(selection.startsAt, selection.endsAt, timezone)}
              </Detail>
            </DetailList>
            <TimezoneNote timezone={timezone} className="mt-2" />
            <p className="mt-3 text-sm">
              <Link
                href={changeHref}
                className="rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Change this
              </Link>
            </p>
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">Price</h3>
            <QuotePanel state={quote} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Checkout: the choice made on the product page, priced for the signed-in
 * customer, with the policies to accept. Needs a sign-in; a visitor is sent
 * to sign in and comes back with the choice intact.
 */
export function Checkout() {
  const { slug, href } = useStore();
  const params = useSearchParams();
  const { status: authStatus, refresh } = useAuth();
  const query = params.toString();
  const selection = useMemo(() => parseSelection(new URLSearchParams(query)), [query]);
  const { status, portal, expired } = useSignedInPortal();

  const product = useQuery({
    queryKey: storeKeys.product(slug, selection?.productSlug ?? ''),
    queryFn: ({ signal }) => api.store(slug).product(selection?.productSlug ?? '', { signal }),
    enabled: selection !== null,
  });

  const heading = (
    <PageHeading
      title="Checkout"
      description="Check your booking, read the policies, and send it to the business."
    />
  );
  const nothing = (
    <>
      {heading}
      <Card>
        <EmptyState
          icon={<ShoppingBag />}
          title="There is nothing to book yet"
          description="Choose a product and a time first. Your choice is then brought here."
          action={
            <Button asChild>
              <Link href={href('/products')}>Browse products</Link>
            </Button>
          }
        />
      </Card>
    </>
  );

  if (!selection) return nothing;
  if (authStatus === 'error') {
    return (
      <Alert variant="danger" title="Your session could not be checked">
        <p>Check your connection and try again.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={refresh}>
          Try again
        </Button>
      </Alert>
    );
  }
  if (status !== 'authenticated' || portal.isPending || expired || product.isPending) {
    return <Loading />;
  }
  if (portal.isError || product.isError) {
    const failed = portal.isError ? portal : product;
    return (
      <>
        {heading}
        <Card>
          <ErrorState
            subject="checkout"
            error={failed.error}
            onRetry={() => void failed.refetch()}
            retrying={failed.isFetching}
          />
        </Card>
      </>
    );
  }
  // A branch or option the product no longer has: start the choice again.
  const item = product.data;
  const known =
    item.branches.some((branch) => branch.id === selection.branchId) &&
    (selection.variantId
      ? item.variants.some((variant) => variant.id === selection.variantId)
      : item.variants.length === 0);
  if (!known) return nothing;

  return (
    <>
      {heading}
      <BookingForm
        // A different choice is a different booking: start the form afresh.
        key={query}
        selection={selection}
        product={item}
        session={portal.data}
      />
    </>
  );
}
