import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { RentalErrorCodes } from '@rentflow/types';
import { ENV, type ApiEnv } from '../config/config.module.js';
import { matchesFileType, SIGNATURE_BYTES } from './file-signature.js';
import { AppException } from '../http/app.exception.js';

export interface SignedUpload {
  url: string;
  /** Headers the upload must send; the link is only valid with them. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface SignedDownload {
  url: string;
  expiresAt: Date;
}

export interface StoredObject {
  sizeBytes: number;
  mimeType: string | null;
}

const isMissing = (error: unknown): boolean => {
  const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata
    ?.httpStatusCode;
  const name = (error as { name?: string } | null)?.name;
  return status === 404 || name === 'NotFound' || name === 'NoSuchKey' || name === 'NoSuchBucket';
};

/** Keeps a file name safe to put in a response header. */
const headerSafe = (fileName: string): string =>
  fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

/**
 * Private object storage behind the S3 API.
 *
 * Nothing in the bucket is public. Files are reached only through links this
 * service signs, which expire after `STORAGE_URL_TTL_SECONDS`. Keys are chosen
 * by the server and always start with the tenant's id.
 */
@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageService.name);
  /** Talks to the store: reads, writes, deletes. */
  private readonly client: S3Client;
  /**
   * Signs the links browsers use. The host is part of a signature, so links
   * are signed for the public address even when the API reaches the store by
   * another one. It never sends a request.
   */
  private readonly signer: S3Client;
  private readonly bucket: string;
  private readonly ttlSeconds: number;

  constructor(@Inject(ENV) private readonly env: ApiEnv) {
    this.bucket = env.S3_BUCKET;
    this.ttlSeconds = env.STORAGE_URL_TTL_SECONDS;
    const options = (endpoint: string) => ({
      endpoint,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
      // Checksums are sent only where the API requires them, so a signed
      // upload link works with a plain PUT from a browser.
      requestChecksumCalculation: 'WHEN_REQUIRED' as const,
      responseChecksumValidation: 'WHEN_REQUIRED' as const,
    });
    this.signer = new S3Client(options(env.S3_ENDPOINT));
    this.client = env.S3_INTERNAL_ENDPOINT
      ? new S3Client(options(env.S3_INTERNAL_ENDPOINT))
      : this.signer;
  }

  /**
   * In development and tests the bucket is created when missing. Deployed
   * environments get their bucket, with its access policy, from infrastructure.
   * A store that cannot be reached does not stop the API from starting: only
   * the file features fail, with a clear error.
   */
  async onModuleInit(): Promise<void> {
    if (this.env.NODE_ENV !== 'development' && this.env.NODE_ENV !== 'test') return;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      if (!isMissing(error)) {
        this.logger.warn('Object storage could not be reached at start-up.');
        return;
      }
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      } catch {
        // Another process may have created it at the same moment.
      }
    }
    // Browsers send files straight to storage and fetch them from it, so the
    // bucket must accept requests from the web application's origins.
    try {
      await this.client.send(
        new PutBucketCorsCommand({
          Bucket: this.bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: [...this.env.CORS_ORIGINS],
                AllowedMethods: ['PUT', 'GET', 'HEAD'],
                AllowedHeaders: ['*'],
                ExposeHeaders: ['ETag'],
                MaxAgeSeconds: 600,
              },
            ],
          },
        }),
      );
    } catch (error) {
      this.logger.warn(
        `The bucket's cross-origin rule could not be set (${(error as Error).name}). Browser uploads will fail until it allows the web origin.`,
      );
    }
  }

  onModuleDestroy(): void {
    this.client.destroy();
    if (this.signer !== this.client) this.signer.destroy();
  }

  private unavailable(): AppException {
    return new AppException(
      503,
      RentalErrorCodes.STORAGE_UNAVAILABLE,
      'File storage is not available right now. Try again in a moment.',
    );
  }

  /** Stores a file the server produced itself. */
  async put(key: string, body: Uint8Array, mimeType: string): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: mimeType,
          ContentLength: body.byteLength,
        }),
      );
    } catch (error) {
      this.logger.error(`Storing an object failed: ${(error as Error).name}`);
      throw this.unavailable();
    }
  }

  /** A link that accepts one upload of exactly this type and size. */
  async signUpload(key: string, mimeType: string, sizeBytes: number): Promise<SignedUpload> {
    const url = await getSignedUrl(
      this.signer,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: mimeType,
        ContentLength: sizeBytes,
      }),
      { expiresIn: this.ttlSeconds, signableHeaders: new Set(['content-type', 'content-length']) },
    );
    return {
      url,
      headers: { 'Content-Type': mimeType },
      expiresAt: new Date(Date.now() + this.ttlSeconds * 1000),
    };
  }

  /** A link that downloads the file under its own name, for a short time. */
  async signDownload(key: string, fileName: string, mimeType: string): Promise<SignedDownload> {
    const url = await getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: mimeType,
        ResponseContentDisposition: `attachment; filename="${headerSafe(fileName)}"`,
      }),
      { expiresIn: this.ttlSeconds },
    );
    return { url, expiresAt: new Date(Date.now() + this.ttlSeconds * 1000) };
  }

  /**
   * A link that shows a picture in the page, for a short time. For pictures
   * the business has chosen to publish; the bucket itself stays private.
   */
  async signView(key: string, mimeType: string): Promise<SignedDownload> {
    const url = await getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: mimeType,
        ResponseContentDisposition: 'inline',
        ResponseCacheControl: `public, max-age=${Math.max(0, this.ttlSeconds - 60)}`,
      }),
      { expiresIn: this.ttlSeconds },
    );
    return { url, expiresAt: new Date(Date.now() + this.ttlSeconds * 1000) };
  }

  /** What is actually in storage under a key, or null when nothing is. */
  async head(key: string): Promise<StoredObject | null> {
    try {
      const found = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { sizeBytes: found.ContentLength ?? 0, mimeType: found.ContentType ?? null };
    } catch (error) {
      if (isMissing(error)) return null;
      this.logger.error(`Reading an object failed: ${(error as Error).name}`);
      throw this.unavailable();
    }
  }

  /**
   * Whether a stored file starts the way its announced type always does. The
   * type on an upload is the sender's word; this reads the first bytes instead.
   */
  async hasContentOfType(key: string, mimeType: string): Promise<boolean> {
    try {
      const found = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Range: `bytes=0-${SIGNATURE_BYTES - 1}`,
        }),
      );
      const start = (await found.Body?.transformToByteArray()) ?? new Uint8Array();
      return matchesFileType(start.subarray(0, SIGNATURE_BYTES), mimeType);
    } catch (error) {
      if (isMissing(error)) return false;
      this.logger.error(`Reading an object failed: ${(error as Error).name}`);
      throw this.unavailable();
    }
  }

  /** Removes a file. Removing one that is not there is not an error. */
  async remove(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      if (isMissing(error)) return;
      this.logger.error(`Removing an object failed: ${(error as Error).name}`);
      throw this.unavailable();
    }
  }
}
