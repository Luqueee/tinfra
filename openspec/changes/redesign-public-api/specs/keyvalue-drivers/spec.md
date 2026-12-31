# Proposed 1.0 delta: scoped stores and cancellable subscriptions ([D09, D13, D17](../../plan.md), ADRs 0013 and 0020)

## MODIFIED Requirements

### Requirement: Offer a typed client on owned resources only

An owned store SHALL offer string `get` and `set`, `delete`, `exists` and `count`, plus `keys`, `ttl`, logical `database` and Pub/Sub where supported. `ttlMs` sets a lifetime and `ttl` reports milliseconds, `null` for no expiry or `undefined` for no key. No implicit client for borrowed stores, generic command executor, value schema or pipeline is introduced. Capabilities SHALL be visible in the inferred client only where supported.

#### Scenario: Write and read a key with a lifetime

- **WHEN** a test sets a key with `ttlMs: 1500` on a millisecond-capable store
- **THEN** it receives a 1500 ms lifetime, not 1500 seconds or a rounded whole-second TTL, and values travel as data, never command text

#### Scenario: Bind a client to a borrowed store

- **WHEN** a caller requests an implicit store client on `external()`
- **THEN** the environment reports that the resource does not offer that capability

#### Scenario: Preserve bounded enumeration and separate connections

- **WHEN** a caller enumerates more keys than the requested limit, or the default 1000, without `partial: true`
- **THEN** `keys` fails with `keys_truncated`, not a silently incomplete assertion; an explicit partial request may return up to the limit
- **AND** selecting `database(n)` leaves the parent selection unchanged, shares one connection for concurrent leases of that number and closes it after the last lease or parent disposal

### Requirement: Publish and subscribe on a store that supports it

A capable store SHALL expose `publish(channel, message)`, which returns how many subscribers received it, `channels(pattern?)` and `subscribe(channels, options?)`. A subscription SHALL resolve only after confirmation for all channels and patterns. A driver without this capability SHALL omit these operations from its types and reject dynamic use. The conformance suite SHALL check both cases. Neither durable delivery nor deduplication is promised.

#### Scenario: Subscribe, then publish

- **WHEN** the caller awaits subscription to a channel and a disjoint pattern, then publishes matching string messages
- **THEN** the subscriber receives the channel and message of each delivery in order on its own connection, and each publish returns 1; arguments are checked before dispatch

#### Scenario: Nobody is listening

- **WHEN** a message is published without subscribers
- **THEN** publication reports zero and a later subscription does not replay the message

#### Scenario: Dispose

- **WHEN** the subscription or owning client is disposed with an outstanding reader
- **THEN** the iterator ends or pending `receive` rejects as closed, not as a fabricated message or timeout; cleanup releases the reader and connection once

#### Scenario: The owner closes before subscription confirmation

- **WHEN** the server has not confirmed a channel or pattern and the owning client closes
- **THEN** the pending subscription rejects and the client releases both connections before reporting successful closure, without waiting for the server to acknowledge the subscription
- **AND** a late confirmation or a concurrent close neither delivers a closed subscription nor releases a connection twice

#### Scenario: A store without publish/subscribe

- **WHEN** a third-party driver supplies only key operations
- **THEN** its client offers no Pub/Sub completions and a dynamically attempted subscription reports the missing capability before opening a subscriber

#### Scenario: A third-party connection reports a disconnect

- **WHEN** a driver implements `subscribe(channels, onMessage, onFailure)` directly or through `defineKeyValueDriver` with its native connection as the first argument
- **THEN** it resolves with `{ close }` after confirmation, hands each `{ channel, message }` to `onMessage` and reports a lost subscription to `onFailure` without reconnecting
- **AND** the client owns the queue, reports the failure after any queued deliveries and calls `close` once

#### Scenario: A logical database is not a channel namespace

- **WHEN** a Redis channel and an overlapping pattern match a publication from another logical database
- **THEN** both server deliveries remain observable; database selection is not channel isolation, and tests requiring separation use distinct channels or instances

### Requirement: Bound a subscription

`receive({ timeoutMs, signal? })` and one `for await` iterator SHALL consume one bounded FIFO, not independent streams. `receive` calls may precede iteration. Concurrent reads or a second iterator SHALL fail without stealing a delivery. An active iterator owns the stream through its body; early exit closes the subscription. Overflow and disconnection SHALL surface as failures, not automatic recovery across a gap.

#### Scenario: A reader falls behind

- **WHEN** more than 10 000 messages arrive before the reader takes any
- **THEN** the reader fails rather than silently dropping deliveries or growing the buffer without bound

#### Scenario: Transfer to the iterator

- **WHEN** A, B and C arrive, two sequential `receive` calls return A and B and the test then starts iterating
- **THEN** the first iteration returns C; `receive` inside the loop and a concurrent iterator are refused, and `break` closes the subscription once

#### Scenario: Two waiters or a disconnected source

- **WHEN** another read starts during an outstanding `receive`
- **THEN** the second fails immediately without disturbing the first; if the transport disconnects the reader sees a terminal failure, not a silent resubscription

### Requirement: Report the lifetime of a key

`ttl(key)` SHALL return the milliseconds left, `null` when the key exists without a lifetime and `undefined` when the key does not exist, matching `get` returning `undefined` for a missing key. A driver SHALL answer the milliseconds left, `-1` for no lifetime and `-2` for no key, and the client alone SHALL give those two values their meaning.

#### Scenario: Tell a key without a lifetime from a missing key

- **WHEN** a test asks `ttl` of a key set with `ttlMs`, of a key set without it and of a key that does not exist
- **THEN** it receives the milliseconds left, `null` and `undefined`

## ADDED Requirements

### Requirement: Cancel a wait without consuming a delivery

The receive deadline SHALL bound waiting for a message, not decoding it. A timeout or caller abort that wins before delivery SHALL detach the waiter and its timer and listeners, consume nothing and leave the open subscription usable. An explicit signal SHALL supplement the managed lifetime, not replace it. The original cancellation reason SHALL remain distinct from timeout, closure and transport failure. A successful delivery cannot be revoked.

#### Scenario: Timeout followed by a late arrival

- **WHEN** an empty wait expires and A arrives before the next read
- **THEN** the wait rejects with a timeout, the next reader receives A once and no abandoned read consumes B

#### Scenario: Abort before reading or while waiting

- **WHEN** a pre-aborted signal is passed with A queued, or a live signal aborts an empty wait just before A arrives
- **THEN** `receive` rejects with that reason, not a timeout, and either the next `receive` or the first iteration still obtains A

#### Scenario: Race delivery, expiry and cancellation

- **WHEN** delivery, deadline and abort compete at a boundary
- **THEN** exactly one outcome settles the call: delivery consumes that queue entry once, or a losing delivery stays first for the next read; no listener, timer or hidden reader survives the wait
- **AND** ending the test still closes its subscriptions; preservation is not replay after disposal

#### Scenario: Abort during asynchronous validation

- **WHEN** the explicit signal aborts while the head message is being validated and before the caller receives it
- **THEN** cancellation leaves the head available in order without a background read claiming it; a late validation result cannot deliver to the aborted caller, reorder the stream or consume the next entry

### Requirement: Validate messages at the subscription boundary

A subscription without `json` SHALL yield `{ channel, message }` with a string message. With `{ json: schema }` it SHALL parse JSON then validate using Standard Schema and expose the inferred output in both consumption modes. Invalid JSON, invalid output or decoder failure SHALL fail the read and close the subscription, never silently skip the delivery or return unvalidated data.

#### Scenario: Inference includes asynchronous transformations

- **WHEN** a schema transforms a JSON string field to a number asynchronously
- **THEN** both `receive` and the iterator see a number in that field and the actual channel; without `json` the raw string remains unchanged

#### Scenario: Malformed or rejected message

- **WHEN** either consumption mode encounters malformed JSON or a rejected schema before a valid message
- **THEN** it reports the channel and safe issue location without logging the payload, closes once and does not skip ahead to the valid message

### Requirement: Obtain the key-value client from the resource capability

An owned store declaration with a driver SHALL expose that capability through the generic binding without a per-technology overload and open its client connection on demand, separate from readiness. Server choice SHALL NOT imply a capability the driver does not implement.

#### Scenario: Use only an endpoint

- **WHEN** a service uses the URL of a Redis, Valkey or Dragonfly binding without a test invoking the store client
- **THEN** the reference resolves and no unused client connection is opened for the test

#### Scenario: Use the store in a private scope

- **WHEN** a test invokes a supported operation on its fresh store
- **THEN** the client uses that instance, closes its connection before the instance and is not inherited by a borrowed replacement
