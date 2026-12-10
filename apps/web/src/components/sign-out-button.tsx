'use client';

import { Button, Spinner, useToast, type ButtonProps } from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** Ends the session, then loads the sign-in page. Shared by every sign-out control. */
export function useSignOut() {
  const { signOut } = useAuth();
  const { toast } = useToast();

  return useMutation({
    mutationFn: signOut,
    // A full page load guarantees nothing from the ended session stays in memory.
    onSuccess: () => window.location.assign('/login'),
    onError: (error) =>
      toast({ variant: 'error', title: 'Could not sign out', description: errorMessage(error) }),
  });
}

type SignOutButtonProps = Pick<ButtonProps, 'variant' | 'size' | 'className'>;

export function SignOutButton({ variant = 'outline', size = 'sm', className }: SignOutButtonProps) {
  const logout = useSignOut();

  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      onClick={() => logout.mutate()}
      disabled={logout.isPending || logout.isSuccess}
    >
      {logout.isPending ? <Spinner /> : <LogOut aria-hidden="true" />}
      Sign out
    </Button>
  );
}
