import type { DownloadLink } from '@rentflow/types';

/**
 * Opens a private file (an agreement, a receipt) in a new tab. The link is
 * short-lived, so it is asked for at the moment of the click. The tab is
 * opened during the click itself, before the link arrives, so the browser
 * does not block it; when it does anyway, this tab goes to the file instead.
 * Rejects when the link cannot be had, leaving nothing open.
 */
export async function openDownload(getLink: () => Promise<DownloadLink>): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const link = await getLink();
    if (tab) tab.location.replace(link.url);
    else window.location.assign(link.url);
  } catch (error) {
    tab?.close();
    throw error;
  }
}
