import type { MetadataRoute } from 'next';
import { APP_URL, STORE_PRIVATE_PATHS } from '@/lib/site';

/**
 * What search engines may read on RentFlow's own address: the product pages
 * and each business's public site, never the staff app, the platform admin,
 * or the pages where someone signs in, pays or sees their own records.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/app/',
        '/admin/',
        '/api/',
        '/status',
        '/accept-invite',
        '/forgot-password',
        '/reset-password',
        '/verify-email',
        ...STORE_PRIVATE_PATHS.map((path) => `/*${path}`),
      ],
    },
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
