'use client';

import {
  MAINTENANCE_PHOTO_MIME_TYPES,
  MAINTENANCE_PHOTOS_PER_ORDER,
  type MaintenancePhotoInfo,
  type MaintenancePhotoStage,
  type WorkOrderDetail,
} from '@rentflow/types';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ImageOff, ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatBytes, MAX_UPLOAD_BYTES, UploadError } from '@/components/documents/use-upload';
import { openDownload } from '@/components/store/open-download';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { useWorkOrderSaved } from './work-order-actions';

const TYPES: readonly string[] = MAINTENANCE_PHOTO_MIME_TYPES;
const ACCEPT = MAINTENANCE_PHOTO_MIME_TYPES.join(',');
const MAX_MEGABYTES = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));
type PhotoMimeType = (typeof MAINTENANCE_PHOTO_MIME_TYPES)[number];

const STAGES: readonly { stage: MaintenancePhotoStage; title: string; hint: string }[] = [
  { stage: 'BEFORE', title: 'Before the work', hint: 'The problem as it was found.' },
  { stage: 'AFTER', title: 'After the work', hint: 'The unit once the work was done.' },
];

function photoProblem(file: File): string | undefined {
  if (!TYPES.includes(file.type)) return 'A photograph must be a JPEG, PNG, or WebP picture.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return `The photograph is larger than ${MAX_MEGABYTES} MB.`;
  if (/[\\/]/.test(file.name)) return 'The file name cannot contain slashes.';
  return undefined;
}

/**
 * Uploads one photograph: reserves it with the API, sends the bytes straight
 * to storage, then tells the API it has arrived. Rejects with an `UploadError`
 * whose message can be shown as it is.
 */
async function uploadPhoto(
  orderId: string,
  stage: MaintenancePhotoStage,
  file: File,
): Promise<WorkOrderDetail> {
  const problem = photoProblem(file);
  if (problem) throw new UploadError(problem);

  let ticket;
  try {
    ticket = await api.maintenance.workOrders.photos.requestUpload(orderId, {
      stage,
      fileName: file.name.slice(0, 200),
      mimeType: file.type as PhotoMimeType,
      sizeBytes: file.size,
    });
  } catch (error) {
    throw new UploadError(errorMessage(error, 'The upload could not be started.'));
  }

  try {
    // The storage link takes exactly this request: no cookies and no other headers.
    const response = await fetch(ticket.upload.url, {
      method: ticket.upload.method,
      headers: ticket.upload.headers,
      body: file,
      credentials: 'omit',
    });
    if (!response.ok) throw new Error(`Storage answered ${response.status}`);
    return await api.maintenance.workOrders.photos.complete(orderId, ticket.photoId);
  } catch (error) {
    // Do not leave a reserved photograph behind when its bytes never arrived.
    void api.maintenance.workOrders.photos.remove(orderId, ticket.photoId).catch(() => undefined);
    throw new UploadError(
      errorMessage(error, 'The photograph could not be sent to storage. Check the connection.'),
    );
  }
}

/** True once the element has come near the visible part of the page. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  return { ref, seen };
}

function PhotoTile({
  order,
  photo,
  canRemove,
  onRemove,
}: {
  order: WorkOrderDetail;
  photo: MaintenancePhotoInfo;
  canRemove: boolean;
  onRemove: () => void;
}) {
  const { toast } = useToast();
  const { ref, seen } = useSeen<HTMLLIElement>();
  const [opening, setOpening] = useState(false);
  // A link that ran out is asked for once more, not over and over.
  const retried = useRef(false);

  // The link is short-lived and each one asked for is recorded, so it is fetched
  // only when the picture scrolls into view, and then kept while the page is open.
  const link = useQuery({
    queryKey: queryKeys.maintenance.photoLink(order.id, photo.id),
    queryFn: () => api.maintenance.workOrders.photos.view(order.id, photo.id),
    enabled: seen,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  async function open() {
    setOpening(true);
    try {
      // A fresh link, asked for at the moment of the click.
      await openDownload(() => api.maintenance.workOrders.photos.view(order.id, photo.id));
    } catch (error) {
      toast({
        variant: 'error',
        title: 'The photograph could not be opened',
        description: errorMessage(error),
      });
    } finally {
      setOpening(false);
    }
  }

  return (
    <li ref={ref} className="flex flex-col overflow-hidden rounded-md border border-border">
      <button
        type="button"
        disabled={opening}
        onClick={() => void open()}
        aria-label={`Open ${photo.fileName} full size`}
        className="relative flex aspect-square w-full items-center justify-center bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {link.data ? (
          // A signed storage link, so it cannot go through the image optimiser.
          <img
            src={link.data.url}
            alt={photo.fileName}
            loading="lazy"
            className="size-full object-cover"
            onError={() => {
              if (retried.current) return;
              retried.current = true;
              void link.refetch();
            }}
          />
        ) : link.isError ? (
          <span className="flex flex-col items-center gap-1 p-2 text-center text-xs text-muted-foreground">
            <ImageOff aria-hidden="true" className="size-6" />
            Preview not available
          </span>
        ) : (
          <Spinner />
        )}
        {opening && (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60">
            <Spinner />
          </span>
        )}
      </button>
      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        <p className="truncate text-xs font-medium" title={photo.fileName}>
          {photo.fileName}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatBytes(photo.sizeBytes)} · {formatDateTime(photo.createdAt, order.timezone)}
        </p>
        <div className="mt-auto flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" disabled={opening} onClick={() => void open()}>
            Open
          </Button>
          {canRemove && (
            <Button
              variant="outline"
              size="sm"
              className="text-destructive"
              aria-label={`Remove ${photo.fileName}`}
              onClick={onRemove}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

interface Failure {
  key: number;
  fileName: string;
  message: string;
}

/** Photographs of the unit before and after the work. */
export function PhotosCard({ order, canManage }: { order: WorkOrderDetail; canManage: boolean }) {
  const { toast } = useToast();
  const saved = useWorkOrderSaved();
  const inputs = useRef<Partial<Record<MaintenancePhotoStage, HTMLInputElement | null>>>({});
  const nextKey = useRef(1);
  const [uploading, setUploading] = useState<{ stage: MaintenancePhotoStage; fileName: string }[]>(
    [],
  );
  const [failures, setFailures] = useState<Failure[]>([]);
  const [removing, setRemoving] = useState<MaintenancePhotoInfo | null>(null);
  const editable = canManage && order.status !== 'CANCELLED';
  const room = MAINTENANCE_PHOTOS_PER_ORDER - order.photos.length - uploading.length;

  function fail(fileName: string, message: string) {
    setFailures((current) => [...current, { key: nextKey.current++, fileName, message }]);
  }

  async function add(stage: MaintenancePhotoStage, files: File[]) {
    setFailures([]);
    const accepted = files.slice(0, Math.max(room, 0));
    for (const file of files.slice(accepted.length)) {
      fail(file.name, `A work order can have at most ${MAINTENANCE_PHOTOS_PER_ORDER} photographs.`);
    }
    if (accepted.length === 0) return;

    setUploading((current) => [
      ...current,
      ...accepted.map((file) => ({ stage, fileName: file.name })),
    ]);
    // One after another, so the photographs keep the order they were chosen in.
    for (const file of accepted) {
      try {
        saved(await uploadPhoto(order.id, stage, file), { calendar: false });
      } catch (error) {
        fail(
          file.name,
          error instanceof UploadError ? error.message : 'The photograph was not uploaded.',
        );
      } finally {
        setUploading((current) => {
          const index = current.findIndex(
            (item) => item.stage === stage && item.fileName === file.name,
          );
          return index < 0 ? current : current.filter((_, at) => at !== index);
        });
      }
    }
  }

  const remove = useMutation({
    mutationFn: (photo: MaintenancePhotoInfo) =>
      api.maintenance.workOrders.photos.remove(order.id, photo.id),
    onSuccess: (result, photo) => {
      toast({ title: 'Photograph removed', description: photo.fileName });
      saved(result, { calendar: false });
      setRemoving(null);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Photographs</CardTitle>
        <CardDescription>
          Up to {MAINTENANCE_PHOTOS_PER_ORDER} photographs for this work order (
          {order.photos.length} so far). JPEG, PNG, or WebP, up to {MAX_MEGABYTES} MB each. Each
          opening is recorded.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {STAGES.map(({ stage, title, hint }) => {
          const photos = order.photos.filter((photo) => photo.stage === stage);
          const pending = uploading.filter((item) => item.stage === stage);
          return (
            <section key={stage} aria-label={title} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col">
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="text-xs text-muted-foreground">{hint}</p>
                </div>
                {editable && (
                  <>
                    <input
                      ref={(element) => {
                        inputs.current[stage] = element;
                      }}
                      type="file"
                      multiple
                      accept={ACCEPT}
                      className="sr-only"
                      tabIndex={-1}
                      aria-label={`Add photographs: ${title.toLowerCase()}`}
                      onChange={(event) => {
                        const files = Array.from(event.target.files ?? []);
                        // Cleared so that choosing the same file again is noticed.
                        event.target.value = '';
                        if (files.length > 0) void add(stage, files);
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={room <= 0 || uploading.length > 0}
                      onClick={() => inputs.current[stage]?.click()}
                    >
                      <ImagePlus aria-hidden="true" />
                      Add photographs
                    </Button>
                  </>
                )}
              </div>
              {photos.length === 0 && pending.length === 0 ? (
                <p className="text-sm text-muted-foreground">No photographs yet.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {photos.map((photo) => (
                    <PhotoTile
                      key={photo.id}
                      order={order}
                      photo={photo}
                      canRemove={editable}
                      onRemove={() => setRemoving(photo)}
                    />
                  ))}
                  {pending.map((item, index) => (
                    <li
                      key={`${item.fileName}-${index}`}
                      role="status"
                      className="flex aspect-square flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground"
                    >
                      <Spinner />
                      <span className="max-w-full truncate">Uploading {item.fileName}…</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {failures.length > 0 && (
          <ul role="alert" className="flex flex-col gap-0.5 text-xs font-medium text-destructive">
            {failures.map((failure) => (
              <li key={failure.key}>
                {failure.fileName}: {failure.message}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <ConfirmDialog
        open={removing !== null}
        destructive
        title="Remove this photograph?"
        description={
          removing
            ? `${removing.fileName} will be removed from ${order.number}. This cannot be undone; it can be uploaded again.`
            : ''
        }
        confirmLabel="Remove photograph"
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : undefined}
        onCancel={() => {
          setRemoving(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
      />
    </Card>
  );
}
