import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { ThemeScript } from '@/components/theme-script';
import { appUrl, SHARE_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from '@/lib/site';
import './globals.css';
import { Providers } from './providers';

/**
 * Read for each request, not when the image is built: one image serves any
 * address (APP_URL is set where it runs), and the canonical and share-image
 * addresses must be that address.
 */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return { ...METADATA, metadataBase: new URL(appUrl()) };
}

const METADATA: Metadata = {
  applicationName: SITE_NAME,
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icons/icon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: [{ url: '/icons/apple-icon.png', sizes: '180x180' }],
  },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: 'en_PH',
    images: [SHARE_IMAGE],
  },
  twitter: { card: 'summary_large_image' },
  // A phone number on a page is a business's, to read, not for the browser to restyle.
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The page background in each theme (globals.css), for the browser's own bars.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f5fb' },
    { media: '(prefers-color-scheme: dark)', color: '#12121c' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script changes the class on <html> before hydration.
    <html lang="en" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
