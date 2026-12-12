'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AuthErrorCodes } from '@rentflow/types';
import { Alert, Button, Field, Input, Spinner, cn } from '@rentflow/ui';
import { registerSchema } from '@rentflow/validation';
import { useQuery } from '@tanstack/react-query';
import { Building2, Check } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { PasswordInput } from '@/components/password-input';
import { PasswordRules } from '@/components/password-rules';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDeploymentMode } from '@/lib/deployment';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

type FieldName = 'businessName' | 'businessTypes' | 'firstName' | 'lastName' | 'email' | 'password';

/** The three steps, in order, with the fields each one holds. */
const STEPS: { title: string; fields: FieldName[] }[] = [
  { title: 'Business name', fields: ['businessName'] },
  { title: 'Business type', fields: ['businessTypes'] },
  { title: 'Your details', fields: ['firstName', 'lastName', 'email', 'password'] },
];
const LAST_STEP = STEPS.length - 1;
const FIELDS = STEPS.flatMap((step) => step.fields);

function StepList({ current }: { current: number }) {
  return (
    <ol className="flex gap-2 text-xs" aria-label="Steps">
      {STEPS.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={step.title}
            aria-current={active ? 'step' : undefined}
            // On a phone the current step is the widest, so its name fits.
            className={
              'flex min-w-0 flex-col gap-1.5 ' + (active ? 'flex-[2] sm:flex-1' : 'flex-1')
            }
          >
            <span
              aria-hidden="true"
              className={
                'h-1.5 rounded-full transition-colors ' +
                (done || active ? 'bg-primary' : 'bg-border')
              }
            />
            <span
              className={
                'flex items-center gap-1.5 truncate ' +
                (active ? 'font-semibold text-foreground' : 'text-muted-foreground')
              }
            >
              {done ? (
                <Check aria-hidden="true" className="size-3.5 shrink-0 text-success" />
              ) : (
                <span aria-hidden="true" className="tabular-nums">
                  {index + 1}.
                </span>
              )}
              <span className="truncate">
                {step.title}
                {done && <span className="sr-only"> (done)</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function RegisterForm() {
  const { setSession } = useAuth();
  const mode = useDeploymentMode();
  const [step, setStep] = useState(0);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    trigger,
    watch,
    setValue,
    clearErrors,
    getFieldState,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      businessName: '',
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      businessTypes: [] as string[],
    },
  });
  const chosen = watch('businessTypes') ?? [];
  // The choices come from the API. When they cannot be read, sign-up goes on without them.
  const businessTypes = useQuery({
    queryKey: queryKeys.businessTypes,
    queryFn: ({ signal }) => api.businessTypes({ signal }),
    staleTime: 10 * 60_000,
    retry: 1,
  });

  // A message under a field goes away once that field is edited; it is checked again on Continue.
  useEffect(() => {
    const subscription = watch((_values, { name }) => {
      if (name) clearErrors(name);
    });
    return () => subscription.unsubscribe();
  }, [watch, clearErrors]);

  useEffect(() => {
    if (step === 0) setFocus('businessName');
    if (step === LAST_STEP) setFocus('firstName');
  }, [step, setFocus]);

  const submit = handleSubmit(async (values) => {
    try {
      // GuestOnly sees the new session and opens the app.
      setSession(await api.auth.register(values));
    } catch (error) {
      reportFormError(error, setError, {
        fields: FIELDS,
        codes: { [AuthErrorCodes.EMAIL_TAKEN]: 'email' },
      });
      // Show the step that holds the field the server refused.
      const refused = STEPS.findIndex((candidate) =>
        candidate.fields.some((field) => getFieldState(field).invalid),
      );
      if (refused >= 0) setStep(refused);
    }
  });

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    if (step === LAST_STEP) return submit(event);
    event.preventDefault();
    if (!(await trigger(STEPS[step]!.fields))) return;
    // One business type is required whenever there are types to choose from.
    if (step === 1 && (businessTypes.data?.length ?? 0) > 0 && chosen.length === 0) {
      setError('businessTypes', {
        type: 'required',
        message: 'Choose a business type to continue',
      });
      return;
    }
    setStep(step + 1);
  };

  // A self-hosted installation serves one business; the API refuses sign-ups there.
  if (mode === 'onprem') {
    return (
      <AuthCard
        title="Sign-up is not offered here"
        icon={<Building2 />}
        description="This RentFlow installation serves a single business. Ask its administrator for an invitation, or sign in if you already have an account."
        footer={
          <>
            Already have an account? <TextLink href="/login">Sign in</TextLink>
          </>
        }
      >
        <Button asChild className="w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your business account"
      icon={<Building2 />}
      description="Set up RentFlow for your rental business. You will be its owner."
      footer={
        <>
          Already have an account? <TextLink href="/login">Sign in</TextLink>
        </>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-5">
        <StepList current={step} />
        <p className="sr-only" role="status">
          Step {step + 1} of {STEPS.length}: {STEPS[step]!.title}
        </p>
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}

        {step === 0 && (
          <Field
            label="Business name"
            hint="The name your customers know you by. You can change it later."
            error={errors.businessName?.message}
          >
            {(control) => (
              <Input autoComplete="organization" {...control} {...register('businessName')} />
            )}
          </Field>
        )}

        {step === 1 && (
          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium">What do you rent out?</legend>
            <p className="text-xs text-muted-foreground">
              Choose the one that fits best. It sets up a category with the usual details for it.
              You can add more types later as your plan allows.
            </p>
            {businessTypes.isPending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Spinner /> Loading business types
              </p>
            )}
            {businessTypes.isError && (
              <Alert variant="warning">
                <div className="flex flex-col items-start gap-2">
                  <span>
                    The business types could not be loaded. Try again, or continue and add your
                    categories after signing up.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={businessTypes.isFetching}
                    onClick={() => void businessTypes.refetch()}
                  >
                    {businessTypes.isFetching && <Spinner />}
                    Try again
                  </Button>
                </div>
              </Alert>
            )}
            {businessTypes.data && (
              // The list scrolls inside its own box and takes the height the window has
              // left (38rem is everything above and below it), so the page itself
              // stays still. On a very short window it keeps 11rem and the page scrolls.
              // The padding keeps focus rings visible.
              <div
                role="radiogroup"
                aria-required="true"
                aria-label="Business types"
                tabIndex={0}
                className="-mx-1 grid max-h-[max(11rem,calc(100dvh-38rem))] gap-2 scrollbar-visible overscroll-contain rounded-lg p-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-2"
              >
                {businessTypes.data.map((type) => {
                  const selected = chosen.includes(type.key);
                  return (
                    <label
                      key={type.key}
                      className={cn(
                        'relative flex cursor-pointer flex-col gap-0.5 rounded-lg border-2 p-3 pr-9 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background',
                        selected
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-primary/40 hover:bg-muted/50',
                      )}
                    >
                      {/* The card is the control: exactly one type, so choosing another replaces it. */}
                      <input
                        type="radio"
                        name="businessType"
                        className="sr-only"
                        checked={selected}
                        onChange={() =>
                          setValue('businessTypes', [type.key], {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }
                      />
                      <span className="font-medium">{type.name}</span>
                      <span className="text-xs text-muted-foreground">{type.description}</span>
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                        >
                          <Check className="size-3.5" />
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
            {errors.businessTypes?.message && (
              <p role="alert" className="text-xs text-destructive">
                {errors.businessTypes.message}
              </p>
            )}
          </fieldset>
        )}

        {step === LAST_STEP && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" error={errors.firstName?.message}>
                {(control) => (
                  <Input autoComplete="given-name" {...control} {...register('firstName')} />
                )}
              </Field>
              <Field label="Last name" error={errors.lastName?.message}>
                {(control) => (
                  <Input autoComplete="family-name" {...control} {...register('lastName')} />
                )}
              </Field>
            </div>
            <Field label="Email" error={errors.email?.message}>
              {(control) => (
                <Input type="email" autoComplete="email" {...control} {...register('email')} />
              )}
            </Field>
            <Field label="Password" hint={<PasswordRules />} error={errors.password?.message}>
              {(control) => (
                <PasswordInput autoComplete="new-password" {...control} {...register('password')} />
              )}
            </Field>
          </>
        )}

        <div className="flex items-center gap-3">
          {step > 0 && (
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setStep(step - 1)}
            >
              Back
            </Button>
          )}
          {step === LAST_STEP ? (
            <SubmitButton pending={isSubmitting} className="flex-1">
              Create account
            </SubmitButton>
          ) : (
            <Button type="submit" className="flex-1">
              Continue
            </Button>
          )}
        </div>
      </form>
    </AuthCard>
  );
}
