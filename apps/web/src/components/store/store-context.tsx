'use client';

import type { StoreInfo } from '@rentflow/types';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { storeHref, storeNextParam } from '@/lib/store';
import { storeKeys } from '@/lib/store-keys';

interface StoreBase {
  slug: string;
  /** The site is being served on the business's own domain. */
  customDomain: boolean;
  /** Origin of the RentFlow application, for pages that only exist there. */
  appUrl: string;
  /** What the server already read, so the first paint has content. */
  initialInfo: StoreInfo | null;
}

const BaseContext = createContext<StoreBase | null>(null);
const InfoContext = createContext<StoreInfo | null>(null);

export function StoreProvider({ children, ...base }: StoreBase & { children: ReactNode }) {
  const { slug, customDomain, appUrl, initialInfo } = base;
  const value = useMemo(
    () => ({ slug, customDomain, appUrl, initialInfo }),
    [slug, customDomain, appUrl, initialInfo],
  );
  return <BaseContext.Provider value={value}>{children}</BaseContext.Provider>;
}

function useBase(): StoreBase {
  const base = useContext(BaseContext);
  if (!base) throw new Error('Store components must be rendered inside a StoreProvider');
  return base;
}

export interface StoreLinks {
  slug: string;
  /** A link to a page of this store, such as "/products". */
  href: (path: string) => string;
  /** A link to a page of RentFlow itself, such as "/forgot-password". */
  appHref: (path: string) => string;
  /** The sign-in page, returning to `path` (inside the store) afterwards. */
  loginHref: (path: string) => string;
  /** The path inside the store ("/account") of a browser path, whichever host it is served on. */
  inner: (pathname: string) => string;
}

export function useStoreLinks(): StoreLinks {
  const { slug, customDomain, appUrl } = useBase();
  return useMemo(() => {
    const href = (path: string) => storeHref(slug, path, customDomain);
    return {
      slug,
      href,
      appHref: (path: string) => (customDomain ? `${appUrl}${path}` : path),
      loginHref: (path: string) =>
        `${href('/login')}?next=${encodeURIComponent(storeNextParam(slug, path))}`,
      inner: (pathname: string) => {
        const prefix = `/${slug}`;
        if (customDomain) return pathname || '/';
        if (pathname === prefix) return '/';
        return pathname.startsWith(`${prefix}/`) ? pathname.slice(prefix.length) : pathname;
      },
    };
  }, [slug, customDomain, appUrl]);
}

/** The business's public profile. Used by the frame, which renders its children once it is known. */
export function useStoreInfoQuery() {
  const { slug, initialInfo } = useBase();
  return useQuery({
    queryKey: storeKeys.info(slug),
    queryFn: ({ signal }) => api.store(slug).info({ signal }),
    initialData: initialInfo ?? undefined,
    staleTime: 60_000,
  });
}

export function StoreInfoProvider({ info, children }: { info: StoreInfo; children: ReactNode }) {
  return <InfoContext.Provider value={info}>{children}</InfoContext.Provider>;
}

/** The business and its links. Only for components rendered inside the store frame. */
export function useStore(): StoreLinks & { info: StoreInfo } {
  const links = useStoreLinks();
  const info = useContext(InfoContext);
  if (!info) throw new Error('useStore must be used inside the store frame');
  return useMemo(() => ({ ...links, info }), [links, info]);
}
