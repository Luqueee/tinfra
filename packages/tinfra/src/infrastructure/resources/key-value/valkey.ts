import { redisDriver } from '../../drivers/redis';
import { defineContainerResource } from '../define';
import { respBuild } from '../resp';
import type { RedisOptions } from '../resp';

/**
 * A Valkey server in a container, ready when it answers `PING`.
 *
 * Needs the `containers` capability. It speaks the Redis protocol, so it takes the same options and
 * the same client as `redis()`.
 *
 * @param options - `password`, `args` and `container`; all optional.
 * @returns A resource with the outputs `url`, `host`, `port` and `address`.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', valkey(), { store: true });
 * ```
 */
export const valkey = defineContainerResource({
  name: 'valkey',
  defaultImage: 'valkey/valkey:8',
  defaultPort: 6379,
  protocol: 'redis',
  keyValueDriver: redisDriver,
  build: (options: RedisOptions = {}, port: number) =>
    respBuild('valkey-server', 'valkey-cli', port, options),
});
