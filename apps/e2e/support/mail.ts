/**
 * Reads the mail the worker sent through Mailpit's HTTP API, to follow the
 * verification and invitation links a person would open from their inbox.
 */
import { MAIL_ORIGIN as MAILPIT } from './urls.js';

interface MailpitSummary {
  ID: string;
}

interface MailpitMessage {
  Text: string;
}

/**
 * The newest link sent to `to` whose path is `path`, as a path with its query
 * (the origin is dropped so the test's own baseURL is used). Waits for the
 * worker to deliver the message.
 */
export async function emailedLink(to: string, path: string, timeoutMs = 60_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const search = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}&limit=20`,
    );
    if (search.ok) {
      const { messages } = (await search.json()) as { messages: MailpitSummary[] };
      // Mailpit lists the newest message first.
      for (const summary of messages) {
        const message = (await (
          await fetch(`${MAILPIT}/api/v1/message/${summary.ID}`)
        ).json()) as MailpitMessage;
        for (const word of message.Text.split(/\s+/)) {
          if (!URL.canParse(word)) continue;
          const url = new URL(word);
          if (url.pathname === path) return `${url.pathname}${url.search}`;
        }
      }
    }
    if (Date.now() > deadline) throw new Error(`No email with a ${path} link reached ${to}.`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
