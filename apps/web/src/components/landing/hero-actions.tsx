'use client';

import { Button } from '@rentflow/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useOnPremises } from '@/lib/deployment';
import { homePath } from '@/lib/navigation';

const ON_DARK = 'focus-visible:ring-white focus-visible:ring-offset-sidebar';

/**
 * The calls to action over the dark hero and closing band. They follow the
 * visitor: the app when signed in, sign-up and pricing on the hosted service,
 * sign-in alone on a self-hosted installation.
 */
export function HeroActions({ size = 'lg' }: { size?: 'md' | 'lg' }) {
  const { status, session } = useAuth();
  const onPremises = useOnPremises();
  const light = `bg-white text-slate-900 hover:bg-white/90 ${ON_DARK}`;
  const ghost = `border border-white/25 bg-transparent text-sidebar-foreground hover:bg-white/10 ${ON_DARK}`;

  if (status === 'authenticated') {
    return (
      <Button asChild size={size} className={light}>
        <Link href={homePath(session)}>
          Open the app
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    );
  }
  if (onPremises) {
    return (
      <Button asChild size={size} className={light}>
        <Link href="/login">
          Sign in
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    );
  }
  return (
    <>
      <Button asChild size={size} className={light}>
        <Link href="/register">
          Create your business account
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
      <Button asChild size={size} variant="outline" className={ghost}>
        <Link href="/login">Sign in</Link>
      </Button>
    </>
  );
}
