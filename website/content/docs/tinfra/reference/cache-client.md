---
title: Cache client
seoTitle: 'Redis, Valkey and Dragonfly cache client reference | Tinfra'
description: Set key lifetimes with ttlMs, select a logical database and receive messages from Redis, Valkey or Dragonfly.
group: Reference
order: 510
---

A `redis()`, `valkey()` or `dragonfly()` binding gives the test a `KeyValueClient` on its `client` property, which connects when first used. A borrowed store gives none. For configuration and a complete test, see [Test a Redis-compatible cache](/guides/cache).

The client closes with the scope that owns it. Tests that share a server share its connection, and each one has its own view of the client. The end of a test, a timeout or a cancellation rejects what that test still waits for (a `for await` over a subscription throws), closes its subscriptions and its `database(n)` clients, and leaves the other tests and the shared connection as they are. Calls through the view of an ended test are rejected too.

Tinfra cannot take back a command that was already sent: the server may still run it, so a write of an aborted test can still arrive. The same is true of the database clients, where an abandoned statement also keeps the shared connection busy until the server finishes it. With `fresh: 'test'` a test has its own server and connection, and nothing of it reaches another test.

## Keys

Keys must be non-empty strings. Values are strings, and key patterns support the wildcards `*` and `?`.

This reference describes the preview API. Lifetimes are in milliseconds. If you used `ttlSeconds: 60`, pass `ttlMs: 60_000` for the same minute and compare the result of `ttl(key)` with a value in milliseconds.

| Method                                 | Returns                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `get(key)`                             | The value, or `undefined`                                                                        |
| `set(key, value, { ttlMs? })`          | Nothing. Replaces the value and its lifetime. `ttlMs` is a positive whole number of milliseconds |
| `delete(key)`                          | `true` when the key existed                                                                      |
| `exists(key)`                          | Whether the key exists                                                                           |
| `count(pattern?)`                      | Number of matching keys                                                                          |
| `keys(pattern?, { limit?, partial? })` | Matching keys in the server's order                                                              |
| `ttl(key)`                             | Milliseconds left, `null` for a key that never expires, `undefined` for a missing key            |

By default, `keys` fails with `keys_truncated` if more than 1000 keys match. Set `limit` to change this threshold. With `partial: true`, the client returns only the first `limit` matches, so the result may omit keys that exist on the server.

## Logical databases

```ts
await using other = await cache.client.database(2);
```

`database(n)` selects logical database `n` on the same server using Redis `SELECT`. The call fails if the number is invalid or the server doesn't support numbered databases.

Clients created from the same parent for the same database number share a connection. Disposing of the last such client closes that connection. Disposing of the parent also closes it, even if a child client is still in scope.

## Publish and subscribe

| Method                          | Returns                                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `publish(channel, message)`     | Number of subscribers that received it. A message nobody listens to is not kept                     |
| `channels(pattern?)`            | Subscribed channels that match. Pattern subscriptions are not listed                                |
| `subscribe(channels, options?)` | A subscription to channel names or patterns (`*`, `?`, `[...]`). Read with `receive` or `for await` |

Wait for `subscribe` to resolve before publishing. The server has then confirmed all the names and patterns. Logical databases separate keys, but Redis channels span databases. Use a unique channel for each test that shares a server. If both a name and a pattern match, the subscriber receives both deliveries.

Closing the client while `subscribe` is waiting for confirmation rejects the pending call and closes the subscriber's connection. A late confirmation cannot reopen it.

```ts
const channel = `orders:${crypto.randomUUID()}`;
await using events = await cache.client.subscribe([channel]);
await cache.client.publish(channel, 'created');
const delivery = await events.receive({ timeoutMs: 1000 });
expect(delivery).toEqual({ channel, message: 'created' });
```

`receive({ timeoutMs, signal? })` waits for the next delivery. A timeout ends the wait without consuming a message. Aborting the signal rejects with its reason and leaves any undelivered message first in the queue, even during validation. The timeout covers arrival only.

By default, `message` is a string. Pass `{ json: schema }` to `subscribe` to parse JSON and validate it with a Standard Schema validator. Both reading methods return the validator's output. Invalid JSON or a failed validation closes the subscription instead of skipping the message.

A `for await` loop continues where `receive` left off. The loop owns the subscription until it exits, including while its body runs. A second reader fails immediately. Breaking out of the loop, disposing of the subscription or disposing of its client closes it. A disconnect or more than 10,000 queued messages fails the subscription. There is no replay.
