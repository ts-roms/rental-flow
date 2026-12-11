/** The address RentFlow itself is served at, without a trailing slash. */
export const APP_URL = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

export const SITE_NAME = 'RentFlow';
export const SITE_TITLE = 'RentFlow · Rental management for every kind of rental business';
export const SITE_DESCRIPTION =
  'Bookings, inventory, pricing, payments, deposits, contracts and an online booking site for car, dress, court, equipment, venue and other rental businesses.';

/** The share picture of RentFlow's own pages (apps/web/public/og.png). */
export const SHARE_IMAGE = {
  url: '/og.png',
  width: 1200,
  height: 630,
  alt: 'RentFlow: rental management for every kind of rental business',
};

/** Pages of a business's public site that search engines should leave alone. */
export const STORE_PRIVATE_PATHS = ['/account', '/book', '/login', '/register'];
