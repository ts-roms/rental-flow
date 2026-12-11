'use client';

import { cn } from '@rentflow/ui';
import { Package } from 'lucide-react';
import { useState } from 'react';
import { storeImageUrl } from '@/lib/store';

interface StoreImageProps {
  /** The picture's path under the API. Null shows the placeholder. */
  path: string | null;
  alt: string;
  /** The box the picture fills, so the page does not jump when it arrives. */
  ratio?: string;
  /** `contain` shows the whole picture, for logos. */
  fit?: 'cover' | 'contain';
  /** Load at once: for the picture at the top of a page. */
  eager?: boolean;
  /** Colours of the box shown when there is no picture. */
  tone?: string;
  className?: string;
}

/**
 * A picture of the business or a product in a box of fixed shape. Pictures
 * are served by the API through short-lived links, so they are plain images
 * rather than optimised ones.
 */
export function StoreImage({
  path,
  alt,
  ratio = 'aspect-[4/3]',
  fit = 'cover',
  eager = false,
  tone = 'bg-muted text-muted-foreground',
  className,
}: StoreImageProps) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const show = path !== null && failedPath !== path;
  return (
    <div className={cn('overflow-hidden rounded-md bg-muted', ratio, className)}>
      {show ? (
        <img
          src={storeImageUrl(path)}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailedPath(path)}
          className={cn('size-full', fit === 'cover' ? 'object-cover' : 'object-contain')}
        />
      ) : (
        <div
          role={alt ? 'img' : undefined}
          aria-label={alt || undefined}
          className={cn('flex size-full items-center justify-center', tone)}
        >
          <Package aria-hidden="true" strokeWidth={1.5} className="size-2/5 max-h-12 max-w-12" />
        </div>
      )}
    </div>
  );
}
