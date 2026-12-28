---
title: Cache client
seoTitle: 'Redis, Valkey and Dragonfly cache client reference | Tinfra'
description: Look up key operations, logical databases and subscription behavior for Redis, Valkey and Dragonfly clients.
group: Reference
order: 510
---

Set `store: true` on a Redis, Valkey or Dragonfly binding to expose a `KeyValueClient` on its `client` property. For configuration and a complete test, see [Test a Redis-compatible cache](/docs/tinfra/guides/cache).

## Keys

Keys must be non-empty strings. Values are strings, and key patterns support the wildcards `*` and `?`.

| Method                                 | Returns                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `get(key)`                             | The value, or `undefined`                                                                  |
| `set(key, value, { ttlSeconds? })`     | Nothing. Replaces the value and its lifetime. `ttlSeconds` is a whole number of at least 1 |
| `delete(key)`                          | `true` when the key existed                                                                |
| `exists(key)`                          | Whether the key exists                                                                     |
| `count(pattern?)`                      | Number of matching keys                                                                    |
| `keys(pattern?, { limit?, partial? })` | Matching keys in the server's order                                                        |
| `ttl(key)`                             | Seconds left, `null` for a key that never expires, `undefined` for a missing key           |

By default, `keys` fails with `keys_truncated` if more than 1000 keys match. Set `limit` to change this threshold. With `partial: true`, the client returns only the first `limit` matches, so the result may omit keys that exist on the server.

## Logical databases

```ts
await using other = await cache.client.database(2);
```

`database(n)` selects logical database `n` on the same server using Redis `SELECT`. The call fails if the number is invalid or the server doesn't support numbered databases.

Clients created from the same parent for the same database number share a connection. Disposing of the last such client closes that connection. Disposing of the parent also closes it, even if a child client is still in scope.

## Publish and subscribe

| Method                      | Returns                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `publish(channel, message)` | Number of subscribers that received it. A message nobody listens to is not kept        |
| `channels(pattern?)`        | Subscribed channels that match. Pattern subscriptions are not listed                   |
| `subscribe(channels)`       | Messages to read once with `for await`. Accepts names and patterns (`*`, `?`, `[...]`) |

Wait for `subscribe` to resolve before publishing the first message. At that point the server has confirmed the subscription. Delivery is at most once, and a reader that falls 10,000 messages behind receives an error. With `await using`, the subscription ends when execution leaves the enclosing scope.
