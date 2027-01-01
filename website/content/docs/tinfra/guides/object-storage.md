---
title: Test object storage
seoTitle: 'Test S3-compatible object storage | Tinfra'
description: Start an S3-compatible store for a test run and write and read an object with the AWS SDK.
group: Guides
order: 44
---

Use `container()` to run [S3Mock](https://github.com/adobe/S3Mock) and the AWS SDK to test bucket and object operations. Tinfra manages the container's lifetime. It doesn't provide a dedicated object storage resource or bucket client.

## Before you start

- Docker running.
- A project with `"type": "module"` in `package.json`.
- These packages:

```sh title="Terminal"
npm install -D tinfra @tinfra/cli vitest@5 @aws-sdk/client-s3
```

## Declare the store

Two bindings share the work. `container()` starts S3Mock on a free port and waits until it answers. `value` builds one S3 client per worker and destroys it afterwards.

```ts title="tinfra.config.ts"
import { S3Client } from '@aws-sdk/client-s3';
import { tinfra } from 'tinfra';
import { container } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra
  .use(docker())
  .bind(
    'objects',
    container({
      image: 'adobe/s3mock',
      endpoints: { url: { protocol: 'http', port: 9090 } },
      ready: { type: 'http', path: '/' },
    }),
  )
  .value(
    's3',
    ({ objects }) =>
      new S3Client({
        endpoint: objects.url,
        region: 'us-east-1',
        forcePathStyle: true,
        // S3Mock accepts any pair. These are not real credentials.
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      }),
    { scope: 'session', needs: ['objects'], dispose: (client) => client.destroy() },
  );
```

## Write the test

Tinfra removes the container, and every object in it, when the run ends, so the test has nothing to delete. Until then all tests share the store; a random bucket name keeps them apart.

```ts title="objects.test.ts"
import { randomUUID } from 'node:crypto';
import { CreateBucketCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores an object', async ({ s3 }) => {
  const Bucket = `tinfra-${randomUUID()}`;
  const Key = 'hello.txt';
  await s3.send(new CreateBucketCommand({ Bucket }));
  await s3.send(new PutObjectCommand({ Bucket, Key, Body: 'hello' }));
  const object = await s3.send(new GetObjectCommand({ Bucket, Key }));
  expect(await object.Body?.transformToString()).toBe('hello');
});
```

```sh title="Terminal"
npx tinfra test
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  1 passed (1)
```

A pass shows that the SDK client can create a bucket, write an object and read the same content back from S3Mock. Bucket naming rules and path-style support differ between providers, so it does not prove that your provider accepts the same calls.

## Use a store that already runs

To test against a real provider or a shared test store, borrow it with `external` instead of starting a container. Keep the check on the endpoint: with an empty one, the AWS SDK sends the requests to AWS.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

const url = process.env.S3_ENDPOINT;
if (!url) throw new Error('Set S3_ENDPOINT to a test object store');

export default tinfra.bind('objects', external({ url }));
```

Create the client from `objects.url` and leave `credentials` out, so the SDK reads them from the environment.

Ownership changes with this setup. Tinfra does not check, isolate or clean a borrowed store: your test must delete the objects and buckets it creates, and a store that is down causes a failure inside the test rather than at startup. Never point a test that deletes data at production.
