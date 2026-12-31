import { Effect } from 'effect';
import type { KeyValueClient } from './model';
import type { KeyValueConnection } from './driver';
import { KeyValueError } from './errors';
import { attempt, refuse } from '../relational/open';
import type { session } from '../relational/open';

/** The one connection of a client, closed when the client is disposed or its owner cancels. */
export type Opened = Awaited<ReturnType<typeof session<KeyValueConnection>>>;

const checkKey = (key: unknown) =>
  typeof key === 'string' && key.length > 0
    ? Effect.void
    : refuse('A key must be a non-empty string');
const checkValue = (value: unknown) =>
  typeof value === 'string' ? Effect.void : refuse('A value must be a string');
const checkPattern = (pattern: unknown) =>
  typeof pattern === 'string' ? Effect.void : refuse('A pattern must be a string');
const checkTtl = (ttl: unknown) =>
  ttl === undefined || (typeof ttl === 'number' && Number.isSafeInteger(ttl) && ttl >= 1)
    ? Effect.void
    : refuse('ttlMs must be a whole number of at least 1');

const defaultKeysLimit = 1000;
const checkLimit = (limit: unknown) =>
  typeof limit === 'number' && Number.isInteger(limit) && limit >= 1
    ? Effect.void
    : refuse('limit must be a whole number of at least 1');
const checkPartial = (partial: unknown) =>
  typeof partial === 'boolean' ? Effect.void : refuse('partial must be a boolean');

/** The commands that read keys without their values. */
function lookups(opened: Opened): Pick<KeyValueClient, 'count' | 'keys' | 'ttl'> {
  return {
    count: (pattern = '*') =>
      opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkPattern(pattern);
          return (yield* attempt(() => connection.scan(pattern))).length;
        }),
      ),
    keys: async (pattern = '*', options = {}) => {
      const { limit = defaultKeysLimit, partial = false } = options;
      // One key more than `limit` is read, only to know whether the result was cut.
      const found = await opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkPattern(pattern);
          yield* checkLimit(limit);
          yield* checkPartial(partial);
          return yield* attempt(() => connection.scan(pattern, limit + 1));
        }),
      );
      if (found.length <= limit) return found;
      if (partial) return found.slice(0, limit);
      throw new KeyValueError(
        'keys_truncated',
        `More than ${limit} keys match '${pattern}'; narrow the pattern, raise limit or pass partial: true`,
      );
    },
    // The driver reports the server's -1 (no lifetime) and -2 (no key); the client owns the meaning.
    ttl: (key) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkKey(key);
          const left = yield* attempt(() => connection.ttl(key));
          return left === -2 ? undefined : left === -1 ? null : left;
        }),
      ),
  };
}

/** The key commands of the client; every argument is checked before the driver. */
export function keyCommands(
  opened: Opened,
): Pick<KeyValueClient, 'get' | 'set' | 'delete' | 'exists' | 'count' | 'keys' | 'ttl'> {
  return {
    get: (key) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkKey(key);
          return yield* attempt(() => connection.get(key));
        }),
      ),
    set: (key, value, options = {}) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkKey(key);
          yield* checkValue(value);
          yield* checkTtl(options.ttlMs);
          yield* attempt(() => connection.set(key, value, options));
        }),
      ),
    delete: (key) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkKey(key);
          return yield* attempt(() => connection.delete(key));
        }),
      ),
    exists: (key) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          yield* checkKey(key);
          return yield* attempt(() => connection.exists(key));
        }),
      ),
    ...lookups(opened),
  };
}
