import { expectTypeOf } from 'vitest';
import { z } from 'zod';
import { tinfra } from '../../../src/runtime/environment';
import { redisDriver } from '../../../src/infrastructure/drivers/redis';
import { redis } from '../../../src/infrastructure/resources/key-value/redis';
import { defineContainerResource } from '../../../src/infrastructure/resources';
import { defineKeyValueDriver, keyValueClient } from '../../../src/runtime/databases';
import type {
  KeyValueClient,
  KeyValueDriver,
  KeyValueDriverSpec,
  Subscription,
} from '../../../src/runtime/databases';

declare const spec: KeyValueDriverSpec<null>;
declare const publishing: Required<
  Pick<KeyValueDriverSpec<null>, 'publish' | 'channels' | 'subscribe'>
>;
declare const numbered: Required<Pick<KeyValueDriverSpec<null>, 'select'>>;
declare const erased: KeyValueDriver;
declare const signal: AbortSignal;

const keys = {
  name: 'keys',
  connect: async () => null,
  close: async () => {},
  get: async () => undefined,
  set: async () => {},
  delete: async () => false,
  exists: async () => false,
  scan: async () => [],
  ttl: async () => -2,
};

// Every command, from a driver that has them all.
const full = await keyValueClient(redisDriver, {}, { signal });
expectTypeOf(full).toEqualTypeOf<KeyValueClient>();
expectTypeOf(await full.database(1)).toEqualTypeOf<KeyValueClient>();
await full.set('k', 'v', { ttlMs: 10 });
// @ts-expect-error seconds are gone, not an alias
await full.set('k', 'v', { ttlSeconds: 10 });
expectTypeOf(await full.ttl('k')).toEqualTypeOf<number | null | undefined>();

const events = await full.subscribe(['orders']);
expectTypeOf(events).toEqualTypeOf<Subscription>();
expectTypeOf((await events.receive({ timeoutMs: 1, signal })).message).toEqualTypeOf<string>();
// @ts-expect-error a read is always bounded
await events.receive({});

const json = await full.subscribe(['orders'], {
  json: z.object({ id: z.string() }).transform(async ({ id }) => Number(id)),
});
expectTypeOf((await json.receive({ timeoutMs: 1 })).message).toEqualTypeOf<number>();
for await (const { message } of json) expectTypeOf(message).toEqualTypeOf<number>();
// @ts-expect-error json takes a Standard Schema
await full.subscribe(['orders'], { json: 'number' });

// Only the keys, from a driver that has nothing else.
const bare = await keyValueClient(defineKeyValueDriver<null>(keys), {});
await bare.get('k');
// @ts-expect-error no numbered databases
await bare.database(1);
// @ts-expect-error no publish
await bare.publish('c', 'm');
// @ts-expect-error no channels
await bare.channels();
// @ts-expect-error no subscribe
await bare.subscribe(['c']);

const channelled = await keyValueClient(defineKeyValueDriver({ ...keys, ...publishing }), {});
await channelled.publish('c', 'm');
// @ts-expect-error no numbered databases
await channelled.database(1);

const numberedOnly = await keyValueClient(defineKeyValueDriver({ ...keys, ...numbered }), {});
// @ts-expect-error no publish, on the client or on one of its databases
await (await numberedOnly.database(1)).publish('c', 'm');

// A spec or a driver whose capabilities the types no longer say promises only the keys.
for (const driver of [defineKeyValueDriver(spec), erased]) {
  const client = await keyValueClient(driver, {});
  // @ts-expect-error unknown capability
  await client.database(1);
  // @ts-expect-error unknown capability
  await client.subscribe(['c']);
}

// The client a test receives keeps what the driver of the declared resource can do.
const custom = defineContainerResource({
  name: 'custom',
  defaultImage: 'custom:1',
  defaultPort: 1,
  protocol: 'custom',
  keyValueDriver: defineKeyValueDriver({ ...keys, ...numbered }),
  build: () => ({
    ready: { type: 'exec', command: ['ping'] },
    expose: { url: () => 'custom://x' },
  }),
});
const lab = await tinfra
  .bind('store', redis(), { fresh: 'test' })
  .bind('custom', custom())
  .start({ needs: ['store', 'custom'] });
await lab.values.store.client.subscribe(['c']);
await (await lab.values.custom.client.database(1)).exists('k');
// @ts-expect-error the technology has no publish/subscribe
await lab.values.custom.client.subscribe(['c']);
