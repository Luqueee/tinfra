import { redisDriver } from '../../drivers/redis';
import { defineContainerResource } from '../define';
import { respBuild } from '../resp';
import type { RedisOptions } from '../resp';

export type { RedisOptions };

/**
 * A Redis server in a container, ready when it answers `PING`.
 *
 * Needs the `containers` capability. Nothing is persisted beyond the session.
 *
 * @param options - `password`, plus the common overrides (`image`, `port`, `hostPort`, `env`,
 * `command`, `ready`); all optional.
 * @returns A resource with the outputs `url` (the password, if any, is URL-encoded), `host`, `port` and `address`.
 * @remarks A `command` override replaces the one that sets the password. Bind it with
 * `{ store: true }` for a typed `client` of its keys.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', redis({ password: 's3cret' }), { store: true });
 * ```
 */
export const redis = defineContainerResource({
  name: 'redis',
  defaultImage: 'redis:7',
  defaultPort: 6379,
  outputs: ['url'],
  keyValueDriver: redisDriver,
  build: (options: RedisOptions = {}) => respBuild('redis-server', 'redis-cli', options),
});
