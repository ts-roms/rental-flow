// Creates the object-storage bucket when it is missing and sets its cross-origin
// rule, for environments where the store is a container (staging).
//
// Runs inside the API image, which already holds the S3 client:
//   node /app/storage-init.mjs
//
// Reads S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
// and CORS_ORIGINS. Safe to repeat. Prints no credentials.
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketCorsCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const say = (message) => process.stdout.write(`${message}\n`);
const fail = (message) => process.stderr.write(`${message}\n`);

const required = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'CORS_ORIGINS',
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) {
  fail(`storage-init: missing ${missing.join(', ')}`);
  process.exit(1);
}

const bucket = process.env.S3_BUCKET;
const origins = process.env.CORS_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
});

try {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    say(`storage-init: bucket "${bucket}" exists`);
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode;
    if (status !== 404 && error?.name !== 'NotFound' && error?.name !== 'NoSuchBucket') throw error;
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    say(`storage-init: bucket "${bucket}" created`);
  }

  // The same rule the API sets for itself in development.
  await client.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: origins,
            AllowedMethods: ['PUT', 'GET', 'HEAD'],
            AllowedHeaders: ['*'],
            ExposeHeaders: ['ETag'],
            MaxAgeSeconds: 600,
          },
        ],
      },
    }),
  );
  say(`storage-init: cross-origin rule set for ${origins.join(', ')}`);
} catch (error) {
  fail(`storage-init: failed (${error?.name ?? 'Error'}): ${error?.message ?? error}`);
  process.exit(1);
} finally {
  client.destroy();
}
