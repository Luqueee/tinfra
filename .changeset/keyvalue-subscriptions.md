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

A custom driver receives `ttlMs` and returns milliseconds from `ttl`. For messaging:

- In `defineKeyValueDriver`, add the fourth argument to `subscribe(client, channels, onMessage, onFailure)`. Call `onFailure(error)` if the connection drops.
- If you implement `KeyValueConnection` directly, replace `subscribe(channels)` returning an iterable with `subscribe(channels, onMessage, onFailure)`. Call `onMessage({ channel, message })` for each delivery and `onFailure(error)` on disconnect. Once the store confirms the subscription, resolve with `{ close }`. Tinfra calls `close` once.

The client type offers `database` only if the driver supports `select`. It offers messaging only
when the driver provides `publish`, `channels` and `subscribe`.

**New.** A subscription can be awaited one message at a time, as well as iterated, and can parse and
validate each message:

```ts
await using events = await cache.client.subscribe(['orders'], {
  json: z.object({ id: z.string() }),
});
await cache.client.publish('orders', JSON.stringify({ id: 'o1' }));
const { message } = await events.receive({ timeoutMs: 1000 }); // { id: string }
```

A timeout or a cancelled read leaves the next message in the queue. A lost connection or more
than 10 000 unread messages ends the subscription with an error.
