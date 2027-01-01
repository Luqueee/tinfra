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
 * @param options - `password`, `args` and `container` (image, port and the rest of how it runs);
 * all optional.
 * @returns A resource with the outputs `url` (the password, if any, is URL-encoded), `host`, `port` and `address`.
 * @remarks With a password, `container.command` is refused: it would drop it. A test
 * that binds it gets `client`, a typed client of its keys that connects when first used.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', redis({ password: 's3cret' }));
 * ```
 */
export const redis = defineContainerResource({
  name: 'redis',
  defaultImage: 'redis:7',
  defaultPort: 6379,
  protocol: 'redis',
  keyValueDriver: redisDriver,
  build: (options: RedisOptions = {}, port: number) =>
    respBuild('redis-server', 'redis-cli', port, options),
});
