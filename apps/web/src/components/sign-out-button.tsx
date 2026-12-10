'use client';

import { Button, Spinner, useToast } from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

export function SignOutButton() {
  const { signOut } = useAuth();
  const { toast } = useToast();

  const logout = useMutation({
    mutationFn: signOut,
    // A full page load guarantees nothing from the ended session stays in memory.
    onSuccess: () => window.location.assign('/login'),
    onError: (error) =>
      toast({ variant: 'error', title: 'Could not sign out', description: errorMessage(error) }),
  });

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => logout.mutate()}
      disabled={logout.isPending || logout.isSuccess}
    >
      {logout.isPending ? <Spinner /> : <LogOut aria-hidden="true" />}
      Sign out
    </Button>
  );
}
