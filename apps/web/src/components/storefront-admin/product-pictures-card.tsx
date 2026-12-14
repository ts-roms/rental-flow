'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { STORE_IMAGES_PER_PRODUCT, type StoreImageInfo } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  Field,
  Input,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { storeImageUpdateSchema } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ImagePlus, Images } from 'lucide-react';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { CardIconTile } from '@/components/icon-card-header';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { UploadError } from '@/components/documents/use-upload';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { errorMessage, reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import {
  STORE_IMAGE_ACCEPT,
  STORE_IMAGE_RULE,
  storeImageUrl,
  useImageUpload,
} from './use-image-upload';

interface Failure {
  key: number;
  fileName: string;
  message: string;
}

type AltValues = z.input<typeof storeImageUpdateSchema>;

function AltTextForm({
  image,
  onSaved,
  onCancel,
}: {
  image: StoreImageInfo;
  onSaved: (saved: StoreImageInfo) => void;
  onCancel: () => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AltValues, unknown, z.output<typeof storeImageUpdateSchema>>({
    resolver: zodResolver(storeImageUpdateSchema),
    defaultValues: { altText: image.altText, sortOrder: image.sortOrder },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      onSaved(await api.storefront.images.update(image.id, values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['altText'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="Description"
        hint="Read aloud to people who cannot see the picture, and shown if it fails to load. Say what is in it."
        error={errors.altText?.message}
      >
        {(props) => (
          <Input autoComplete="off" maxLength={200} {...props} {...register('altText')} />
        )}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onCancel}>
        Save description
      </FormFooter>
    </form>
  );
}

/** The pictures customers see for one product on the public site. */
export function ProductPicturesCard({
  product,
  canManage,
}: {
  product: { id: string; name: string };
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);
  const upload = useImageUpload({ kind: 'PRODUCT', productId: product.id });
  const [uploading, setUploading] = useState<string[]>([]);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [editing, setEditing] = useState<StoreImageInfo | null>(null);
  const [removing, setRemoving] = useState<StoreImageInfo | null>(null);

  const key = queryKeys.storefront.productImages(product.id);
  const images = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.storefront.images.forProduct(product.id, { signal }),
  });
  const list = images.data ?? [];
  const room = STORE_IMAGES_PER_PRODUCT - list.length - uploading.length;

  // The site's checklist and product cards follow the pictures.
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.storefront.all });

  function fail(fileName: string, message: string) {
    setFailures((current) => [...current, { key: nextKey.current++, fileName, message }]);
  }

  async function add(files: File[]) {
    setFailures([]);
    const accepted = files.slice(0, Math.max(room, 0));
    for (const file of files.slice(accepted.length)) {
      fail(file.name, `A product can have at most ${STORE_IMAGES_PER_PRODUCT} pictures.`);
    }
    if (accepted.length === 0) return;

    setUploading((current) => [...current, ...accepted.map((file) => file.name)]);
    // One after another, so the pictures keep the order they were chosen in.
    for (const file of accepted) {
      try {
        const image = await upload(file);
        queryClient.setQueryData<StoreImageInfo[]>(key, (current) => [...(current ?? []), image]);
      } catch (error) {
        fail(
          file.name,
          error instanceof UploadError ? error.message : 'The picture was not uploaded.',
        );
      } finally {
        setUploading((current) => {
          const index = current.indexOf(file.name);
          return index < 0 ? current : current.filter((_, at) => at !== index);
        });
      }
    }
    await refresh();
  }

  const move = useMutation({
    mutationFn: async ({ image, by }: { image: StoreImageInfo; by: -1 | 1 }) => {
      const from = list.findIndex((other) => other.id === image.id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= list.length) return;
      const order = [...list];
      order.splice(to, 0, ...order.splice(from, 1));
      // Shown at once; the saved order follows.
      queryClient.setQueryData<StoreImageInfo[]>(
        key,
        order.map((other, index) => ({ ...other, sortOrder: index })),
      );
      // Positions are renumbered from zero, so pictures that shared a position are told apart.
      await Promise.all(
        order.flatMap((other, index) =>
          other.sortOrder === index
            ? []
            : [
                api.storefront.images.update(other.id, {
                  altText: other.altText,
                  sortOrder: index,
                }),
              ],
        ),
      );
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'The order was not saved',
        description: errorMessage(error),
      }),
    onSettled: refresh,
  });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={Images} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Pictures</CardTitle>
          <CardDescription>
            Shown to customers on the public site. The first picture is the one on product cards. Up
            to {STORE_IMAGES_PER_PRODUCT} pictures; {STORE_IMAGE_RULE}
          </CardDescription>
        </div>
        {canManage && (
          <>
            <input
              ref={input}
              type="file"
              multiple
              accept={STORE_IMAGE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-label={`Add pictures of ${product.name}`}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                // Cleared so that choosing the same file again is noticed.
                event.target.value = '';
                if (files.length > 0) void add(files);
              }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={!images.isSuccess || room <= 0}
              onClick={() => input.current?.click()}
            >
              <ImagePlus aria-hidden="true" />
              Add pictures
            </Button>
          </>
        )}
      </CardHeader>

      {images.isPending ? (
        <RowsSkeleton label="Loading the pictures" rows={2} />
      ) : images.isError ? (
        <ErrorState
          subject="the pictures"
          error={images.error}
          onRetry={() => void images.refetch()}
          retrying={images.isFetching}
        />
      ) : (
        <CardContent className="flex flex-col gap-4">
          {list.length === 0 && uploading.length === 0 ? (
            <EmptyState
              icon={<Images />}
              title="No pictures yet"
              description="Without a picture, the product is shown on the public site with its name only."
              className="py-6"
            />
          ) : (
            <ul
              aria-label={`Pictures of ${product.name}`}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              {list.map((image, index) => {
                const label = image.altText || image.fileName;
                return (
                  <li
                    key={image.id}
                    className="flex flex-col overflow-hidden rounded-md border border-border"
                  >
                    {/* The address redirects to a signed storage link, so it cannot be optimised. */}
                    <img
                      src={storeImageUrl(image)}
                      alt={image.altText}
                      loading="lazy"
                      className="aspect-square w-full bg-muted object-cover"
                    />
                    <div className="flex flex-1 flex-col gap-2 p-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          {index + 1} of {list.length}
                        </span>
                        {index === 0 && <Badge variant="info">On product cards</Badge>}
                      </div>
                      <p className="break-words text-sm">
                        {image.altText || (
                          <span className="text-muted-foreground">No description</span>
                        )}
                      </p>
                      {canManage && (
                        <div className="mt-auto flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="icon"
                            className="size-8"
                            aria-label={`Move ${label} earlier`}
                            disabled={index === 0 || move.isPending}
                            onClick={() => move.mutate({ image, by: -1 })}
                          >
                            <ArrowLeft aria-hidden="true" />
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            className="size-8"
                            aria-label={`Move ${label} later`}
                            disabled={index === list.length - 1 || move.isPending}
                            onClick={() => move.mutate({ image, by: 1 })}
                          >
                            <ArrowRight aria-hidden="true" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Describe ${label}`}
                            onClick={() => setEditing(image)}
                          >
                            Describe
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive"
                            aria-label={`Remove ${label}`}
                            onClick={() => setRemoving(image)}
                          >
                            Remove
                          </Button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
              {uploading.map((fileName, index) => (
                <li
                  key={`${fileName}-${index}`}
                  role="status"
                  className="flex aspect-square flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border p-3 text-center text-sm text-muted-foreground"
                >
                  <Spinner />
                  <span className="max-w-full truncate">Uploading {fileName}…</span>
                </li>
              ))}
            </ul>
          )}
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
      )}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Describe this picture"
      >
        {editing && (
          <AltTextForm
            image={editing}
            onCancel={() => setEditing(null)}
            onSaved={(saved) => {
              queryClient.setQueryData<StoreImageInfo[]>(key, (current) =>
                current?.map((other) => (other.id === saved.id ? saved : other)),
              );
              setEditing(null);
              toast({ title: 'Description saved' });
            }}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title="Remove this picture?"
        description={(image) =>
          `${image.fileName} will be removed from ${product.name} and from the public site. This cannot be undone; the picture can be uploaded again.`
        }
        confirmLabel="Remove picture"
        action={(image) => api.storefront.images.remove(image.id)}
        success={(image) => ({ title: 'Picture removed', description: image.fileName })}
        invalidate={queryKeys.storefront.all}
      />
    </Card>
  );
}
