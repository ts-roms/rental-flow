import { getStoreInfo, getStoreProductSlugs, storeRequest, storeUrl } from '@/lib/store-server';

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * The sitemap of a business's public site: its home page, its catalogue and
 * every product a visitor can see. Addresses match the site the request came
 * in on, so a business on its own domain lists that domain.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [info, request] = await Promise.all([getStoreInfo(slug), storeRequest()]);
  if (info.state === 'missing') return new Response('Not found', { status: 404 });
  const products = info.state === 'found' ? await getStoreProductSlugs(slug) : null;
  // Better no sitemap for a moment than one that says the products are gone.
  if (products === null) {
    return new Response('Temporarily unavailable', {
      status: 503,
      headers: { 'Retry-After': '60' },
    });
  }
  const paths = ['/', '/products', ...products.map((product) => `/products/${product}`)];
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...paths.map((path) => `  <url><loc>${escapeXml(storeUrl(slug, path, request))}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
