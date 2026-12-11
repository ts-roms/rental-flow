import { STORE_PRIVATE_PATHS } from '@/lib/site';
import { storeHref } from '@/lib/store';
import { getStoreInfo, storeRequest, storeUrl } from '@/lib/store-server';

/**
 * robots.txt of a business's public site. On the business's own domain this
 * is "/robots.txt"; on RentFlow's address the file at the root speaks for
 * every site, and this one only repeats it for the one business.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [info, request] = await Promise.all([getStoreInfo(slug), storeRequest()]);
  if (info.state === 'missing') return new Response('Not found', { status: 404 });
  const lines = [
    'User-agent: *',
    `Allow: ${storeHref(slug, '/', request.customDomain)}`,
    ...STORE_PRIVATE_PATHS.map(
      (path) => `Disallow: ${storeHref(slug, path, request.customDomain)}`,
    ),
    '',
    `Sitemap: ${storeUrl(slug, '/sitemap.xml', request)}`,
    '',
  ];
  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
