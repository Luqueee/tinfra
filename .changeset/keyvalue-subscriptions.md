---
'tinfra': minor
---

Key-value clients state lifetimes in milliseconds, read subscriptions under a deadline and only
offer what their driver does.

**Breaking.** Lifetimes are milliseconds everywhere; `ttlSeconds` is gone:

```ts
await cache.client.set('session:1', 'ana', { ttlMs: 60_000 }); // was { ttlSeconds: 60 }
await cache.client.ttl('session:1'); // milliseconds left, up to 60_000
```

A custom key-value driver receives `ttlMs`, returns milliseconds from `ttl`, and its `subscribe`
hands messages over as they arrive instead of returning an iterable:

```ts
subscribe: async (client, channels, onMessage, onFailure) => ({ close: async () => {} }),
```

A client of a driver without numbered databases or publish/subscribe no longer has those methods in
its type.

**New.** A subscription can be awaited one message at a time, as well as iterated, and can parse and
validate each message:

```ts
await using events = await cache.client.subscribe(['orders'], {
  json: z.object({ id: z.string() }),
});
await cache.client.publish('orders', JSON.stringify({ id: 'o1' }));
const { message } = await events.receive({ timeoutMs: 1000 }); // { id: string }
```

A subscription now fails, instead of ending quietly, when the connection is lost or its reader is
10 000 messages behind.
