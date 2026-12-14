'use client';

import { idleReportSeconds } from '@rentflow/types';
import { Button, Dialog } from '@rentflow/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { loginPath } from '@/lib/navigation';

/** Shared by every tab of the app, so using one keeps the others signed in too. */
const SHARED_KEY = 'rentflow:last-activity';

/** Things a person does. Background requests, timers and pages loading data are not among them. */
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/** Seconds of warning before signing out: a minute, or half the time-out when that is shorter. */
const warningSeconds = (timeout: number) => Math.max(5, Math.min(60, Math.floor(timeout / 2)));

function sharedActivity(): number {
  try {
    return Number(window.localStorage.getItem(SHARED_KEY)) || 0;
  } catch {
    return 0;
  }
}

function shareActivity(at: number) {
  try {
    window.localStorage.setItem(SHARED_KEY, String(at));
  } catch {
    // Storage may be blocked; this tab still counts its own activity.
  }
}

/** "1:05", or "45 seconds" under a minute. */
function countdownWords(seconds: number) {
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Signs staff out once nobody has used the app for the business's idle
 * time-out, after a warning they can answer. The server keeps the same rule,
 * so a tab left open cannot be used once the time is up even if this never ran.
 */
export function IdleWatcher({ timeoutSeconds }: { timeoutSeconds: number }) {
  const queryClient = useQueryClient();
  const lastActivity = useRef(Date.now());
  const lastReported = useRef(0);
  const lastShared = useRef(0);
  const signingOut = useRef(false);
  const warningRef = useRef(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  const reportEvery = idleReportSeconds(timeoutSeconds) * 1000;
  const warnAt = warningSeconds(timeoutSeconds);

  /** Tells the server, at most once per reporting interval unless `now` is set. */
  const report = useCallback(
    (at: number, now = false) => {
      if (!now && at - lastReported.current < reportEvery) return;
      lastReported.current = at;
      // A refused report means the session has ended; the next real request says why.
      void api.auth.activity().catch(() => undefined);
    },
    [reportEvery],
  );

  const recordActivity = useCallback(
    (now = false) => {
      const at = Date.now();
      lastActivity.current = at;
      if (now || at - lastShared.current >= 1000) {
        lastShared.current = at;
        shareActivity(at);
      }
      report(at, now);
    },
    [report],
  );

  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    await api.auth.logout().catch(() => undefined);
    queryClient.clear();
    const { pathname, search } = window.location;
    // A full page load leaves nothing from the ended session in memory.
    window.location.assign(loginPath(pathname + search, 'idle'));
  }, [queryClient]);

  // Loading or reloading the page is use; so is everything the person does after.
  useEffect(() => {
    recordActivity(true);
    function onActivity() {
      // While the warning is up, only its button keeps the session.
      if (warningRef.current) return;
      recordActivity();
    }
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, onActivity, { passive: true, capture: true });
    }
    return () => {
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, onActivity, { capture: true });
      }
    };
  }, [recordActivity]);

  // Checks the clock every second. Hidden tabs tick slowly, which is fine: the
  // time left is worked out from when the person was last active, not counted down.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const last = Math.max(lastActivity.current, sharedActivity());
      lastActivity.current = last;
      const left = Math.ceil(timeoutSeconds - (Date.now() - last) / 1000);
      if (left <= 0) {
        void signOut();
        return;
      }
      const warn = left <= warnAt;
      warningRef.current = warn;
      setRemaining(warn ? left : null);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [timeoutSeconds, warnAt, signOut]);

  function staySignedIn() {
    warningRef.current = false;
    setRemaining(null);
    recordActivity(true);
  }

  return (
    <Dialog
      open={remaining !== null}
      onClose={staySignedIn}
      size="sm"
      title="Are you still there?"
      description="RentFlow has not been used for a while. To keep the business safe, you will be signed out unless you carry on."
      footer={
        <>
          <Button variant="outline" onClick={() => void signOut()}>
            Sign out now
          </Button>
          <Button onClick={staySignedIn}>Stay signed in</Button>
        </>
      }
    >
      <p className="text-sm">
        Signing out in{' '}
        <span className="font-semibold tabular-nums">{countdownWords(remaining ?? 0)}</span>.
      </p>
    </Dialog>
  );
}
