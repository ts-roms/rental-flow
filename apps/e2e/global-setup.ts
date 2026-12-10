import { resetRateLimits } from './support/platform.js';
import { API_ORIGIN, MAIL_ORIGIN, WEB_ORIGIN } from './support/urls.js';

const WEB_URL = `${WEB_ORIGIN}/login`;
const API_READY_URL = `${API_ORIGIN}/health/ready`;
const API_LIVE_URL = `${API_ORIGIN}/health/live`;
const MAIL_URL = `${MAIL_ORIGIN}/api/v1/info`;

/** An API process that has been up this long is past its start-up restart. */
const SETTLED_UPTIME_SECONDS = 60;
/** How long a freshly started API process must keep answering before tests begin. */
const STEADY_SECONDS = 25;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(name: string, url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last: string;
  for (;;) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return;
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (Date.now() > deadline) {
      throw new Error(`${name} did not answer at ${url} (${last}). Is the stack running?`);
    }
    await sleep(1_000);
  }
}

/** Seconds the API process has been running, or undefined while it is not answering. */
async function apiUptime(): Promise<number | undefined> {
  try {
    const live = await fetch(API_LIVE_URL, { signal: AbortSignal.timeout(5_000) });
    const ready = await fetch(API_READY_URL, { signal: AbortSignal.timeout(5_000) });
    if (!live.ok || !ready.ok) return undefined;
    const body = (await live.json()) as { data?: { uptimeSeconds?: number } };
    return body.data?.uptimeSeconds;
  } catch {
    return undefined;
  }
}

/**
 * In development the API runs under `tsc --watch` and `node --watch`. On a cold
 * start the compiler's first emit lands a few seconds after the API has begun
 * answering and restarts it once. A test that is mid-request at that moment
 * fails for a reason that has nothing to do with the product, so the suite
 * waits until one API process has answered without a gap for a while. An API
 * that has already been up for a minute is used straight away.
 */
async function waitForSteadyApi(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let steadySince: number | undefined;
  let previous: number | undefined;
  for (;;) {
    const uptime = await apiUptime();
    if (uptime === undefined || (previous !== undefined && uptime < previous)) {
      // Not answering, or a new process took over: start counting again.
      steadySince = undefined;
    } else {
      if (uptime >= SETTLED_UPTIME_SECONDS) return;
      steadySince ??= Date.now();
      if (Date.now() - steadySince >= STEADY_SECONDS * 1_000) return;
    }
    previous = uptime;
    if (Date.now() > deadline) {
      throw new Error(`The API at ${API_ORIGIN} kept restarting and never settled.`);
    }
    await sleep(1_000);
  }
}

/**
 * Runs once, after Playwright has started (or found) the dev servers.
 *
 * Registration and sign-in are rate limited per IP address, and every test
 * comes from the same address. The counters are cleared the way the API's own
 * integration harness clears them, so one run cannot make the next one fail.
 */
export default async function globalSetup(): Promise<void> {
  await waitFor('The API', API_READY_URL, 240_000);
  await waitForSteadyApi(240_000);
  await waitFor('The web app', WEB_URL, 240_000);
  await waitFor('Mailpit', MAIL_URL, 30_000);
  await resetRateLimits();
}
