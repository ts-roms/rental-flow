'use client';

import type { StoreImageInfo, StorefrontSettings } from '@rentflow/types';
import { Alert, Button, Card, CardContent, Spinner, useToast } from '@rentflow/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ImageOff, GalleryHorizontal, Sparkles, Upload, type LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { IconCardHeader } from '@/components/icon-card-header';
import { formatBytes, UploadError } from '@/components/documents/use-upload';
import {
  STORE_IMAGE_ACCEPT,
  STORE_IMAGE_RULE,
  storeImageUrl,
  useImageUpload,
} from '@/components/storefront-admin/use-image-upload';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

interface SiteImageCardProps {
  kind: 'LOGO' | 'BANNER';
  /** "logo" or "banner", as it reads inside a sentence. */
  noun: string;
  icon: LucideIcon;
  title: string;
  description: string;
  image: StoreImageInfo | null;
  canManage: boolean;
}

function SiteImageCard({
  kind,
  noun,
  icon,
  title,
  description,
  image,
  canManage,
}: SiteImageCardProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const upload = useImageUpload({ kind });
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<StoreImageInfo | null>(null);

  async function send(file: File) {
    setProblem(null);
    setUploading(true);
    try {
      await upload(file);
      toast({ title: image ? `The ${noun} was replaced` : `The ${noun} was added` });
      // The picture is part of the settings, and of the checklist.
      await queryClient.invalidateQueries({ queryKey: queryKeys.storefront.settings });
    } catch (error) {
      setProblem(error instanceof UploadError ? error.message : `The ${noun} was not uploaded.`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card>
      <IconCardHeader
        icon={icon}
        tone={image ? 'success' : 'primary'}
        title={title}
        description={`${description} ${STORE_IMAGE_RULE}`}
      />
      <CardContent className="flex flex-col gap-4">
        {image ? (
          <div className="flex flex-col gap-2">
            {/* The address redirects to a signed storage link, so it cannot be optimised. */}
            <img
              src={storeImageUrl(image)}
              alt={`The current ${noun}`}
              className={
                kind === 'LOGO'
                  ? 'h-24 w-auto max-w-full self-start rounded-md border border-border bg-muted object-contain'
                  : 'max-h-56 w-full rounded-md border border-border bg-muted object-contain'
              }
            />
            <p className="break-all text-xs text-muted-foreground">
              {image.fileName} · {formatBytes(image.sizeBytes)}
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
            <ImageOff aria-hidden="true" className="size-4 shrink-0" />
            No {noun} yet.
          </div>
        )}
        {problem && <Alert variant="danger">{problem}</Alert>}
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={input}
              type="file"
              accept={STORE_IMAGE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-label={`Choose a ${noun}`}
              onChange={(event) => {
                const file = event.target.files?.[0];
                // Cleared so that choosing the same file again is noticed.
                event.target.value = '';
                if (file) void send(file);
              }}
            />
            <Button variant="outline" disabled={uploading} onClick={() => input.current?.click()}>
              {uploading ? <Spinner /> : <Upload aria-hidden="true" />}
              {uploading ? 'Uploading…' : image ? `Replace the ${noun}` : `Upload a ${noun}`}
            </Button>
            {image && (
              <Button
                variant="outline"
                className="text-destructive"
                disabled={uploading}
                onClick={() => setRemoving(image)}
              >
                Remove
                <span className="sr-only"> the {noun}</span>
              </Button>
            )}
          </div>
        )}
      </CardContent>

      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title={`Remove the ${noun}?`}
        description={() =>
          `The public site will be shown without a ${noun}. This cannot be undone; the picture can be uploaded again.`
        }
        confirmLabel={`Remove the ${noun}`}
        action={(target) => api.storefront.images.remove(target.id)}
        success={() => ({ title: `The ${noun} was removed` })}
        invalidate={queryKeys.storefront.settings}
      />
    </Card>
  );
}

/** The two pictures that belong to the site as a whole. Product pictures are set on each product. */
export function PicturesTab({
  settings,
  canManage,
}: {
  settings: StorefrontSettings;
  canManage: boolean;
}) {
  return (
    <>
      <SiteImageCard
        kind="LOGO"
        noun="logo"
        icon={Sparkles}
        title="Logo"
        description="Shown at the top of every page of the site."
        image={settings.logo}
        canManage={canManage}
      />
      <SiteImageCard
        kind="BANNER"
        noun="banner"
        icon={GalleryHorizontal}
        title="Banner"
        description="The wide picture across the site's front page."
        image={settings.banner}
        canManage={canManage}
      />
      <p className="text-sm text-muted-foreground">
        Pictures of what you rent out are added on each product&rsquo;s own page, under Products.
      </p>
    </>
  );
}
