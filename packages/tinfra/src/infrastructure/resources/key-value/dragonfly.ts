import { redisDriver } from '../../drivers/redis';
import { defineContainerResource } from '../define';
import { respBuild } from '../resp';
import type { RedisOptions } from '../resp';

/**
 * A Dragonfly server in a container, ready when it answers `PING`.
 *
 * Needs the `containers` capability. It speaks the Redis protocol, so it takes the same options and
 * the same client as `redis()`.
 *
 * @param options - `password`, plus the common overrides; all optional.
 * @returns A resource with the outputs `url`, `host`, `port` and `address`.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', dragonfly(), { store: true });
 * ```
 */
export const dragonfly = defineContainerResource({
  name: 'dragonfly',
  defaultImage: 'docker.dragonflydb.io/dragonflydb/dragonfly:v2.1.0',
  defaultPort: 6379,
  outputs: ['url'],
  keyValueDriver: redisDriver,
  build: (options: RedisOptions = {}) => respBuild('dragonfly', 'redis-cli', options),
});
