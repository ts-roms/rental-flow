'use client';

import { ApiError } from '@rentflow/sdk';
import type { AuthContext, PermissionKey } from '@rentflow/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { queryKeys, SESSION_SCOPE } from '@/lib/query-keys';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

interface AuthState {
  session: AuthContext | null;
  status: AuthStatus;
  can: (permission: PermissionKey) => boolean;
  /**
   * Stores the session returned by sign-in, registration, invitation acceptance, or a tenant
   * switch, and discards data cached for the session it replaces.
   */
  setSession: (session: AuthContext) => void;
  /** Re-reads the session, for example after an API failure or a change to the user's own roles. */
  refresh: () => void;
  /** Ends the session on the server and drops everything cached for it. */
  signOut: () => Promise<void>;
}

const AuthStateContext = createContext<AuthState | null>(null);

function isSignedOut(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.me,
    // "Nobody is signed in" is an answer, not a failure, so it resolves to null.
    queryFn: async ({ signal }): Promise<AuthContext | null> => {
      try {
        return await api.auth.me({ signal });
      } catch (error) {
        if (isSignedOut(error)) return null;
        throw error;
      }
    },
    retry: (failureCount, error) => !isSignedOut(error) && failureCount < 1,
    staleTime: 5 * 60_000,
  });

  const setSession = useCallback(
    (session: AuthContext) => {
      queryClient.setQueryData(queryKeys.me, session);
      // Anything cached for the previous user or business must not be shown to the new one.
      void queryClient.resetQueries({ queryKey: [SESSION_SCOPE] });
    },
    [queryClient],
  );

  const refresh = useCallback(() => void refetch(), [refetch]);

  const signOut = useCallback(async () => {
    await api.auth.logout();
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<AuthState>(() => {
    const session = data ?? null;
    const status: AuthStatus = isPending
      ? 'loading'
      : session
        ? 'authenticated'
        : isError
          ? 'error'
          : 'unauthenticated';
    const held = new Set<PermissionKey>(session?.permissions);
    return {
      session,
      status,
      can: (permission) => held.has(permission),
      setSession,
      refresh,
      signOut,
    };
  }, [data, isPending, isError, setSession, refresh, signOut]);

  return <AuthStateContext.Provider value={value}>{children}</AuthStateContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthStateContext);
  if (!context) throw new Error('useAuth must be used inside an AuthProvider');
  return context;
}

/** The signed-in session. Only for components rendered inside the app shell, which guarantees one. */
export function useSession(): AuthContext {
  const { session } = useAuth();
  if (!session) throw new Error('useSession must be used inside the signed-in app shell');
  return session;
}

/** Time zone in which the current business sees dates. Undefined falls back to the viewer's own. */
export function useTimezone(): string | undefined {
  return useAuth().session?.tenant?.timezone;
}
