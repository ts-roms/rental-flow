import type { MetadataRoute } from 'next';
import { appUrl } from '@/lib/site';

/**
 * RentFlow's own pages. A business's public site has its own sitemap, at
 * "/<its address>/sitemap.xml" (or "/sitemap.xml" on its own domain); there is
 * no public list of businesses to gather them from, by design.
 */
// The address is read when asked, not when the image is built.
export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const APP_URL = appUrl();
  return [
    { url: `${APP_URL}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${APP_URL}/register`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${APP_URL}/login`, changeFrequency: 'yearly', priority: 0.3 },
  ];
}
