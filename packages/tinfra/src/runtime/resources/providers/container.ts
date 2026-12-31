import type { Resource } from '..';
import { provider } from './container-provider';
import type { ContainerOptions, ContainerOutputs } from './container-options';
import { checkHostOptions } from './container-host-options';

const reserved = ['host', 'port', 'address'];

/**
 * A container that Tinfra starts for the session and removes afterwards.
 *
 * It needs the `containers` capability (`tinfra.use(docker())`, or `capabilities.containers` in
 * `withSession`); without it the session fails with a message that says so. The container is
 * labelled with `tinfra.session` and `tinfra.resource`, and removed even when the session fails.
 *
 * @typeParam Extra - Names of the extra outputs declared in `expose`.
 * @param options - Image or Dockerfile build, published port, environment, readiness and derived outputs.
 * @returns A resource with the outputs `host`, `port`, `address` and one per `expose` key.
 * @throws If an `expose` key is reserved, `hostPort` is set without `port` or with
 * `network: 'host'`, not exactly one of `image` and `build` is given, or `binds`, `volumes`,
 * `capAdd`, `capDrop` or `stopTimeoutMs` hold an invalid value (a relative container path, an
 * unknown capability name, a negative timeout, the same path twice).
 * @remarks Pinned host ports collide across concurrent sessions; the default random port does not.
 * With `network: 'host'` the default readiness probe is TCP on 127.0.0.1 at `port`.
 * @example
 * ```ts
 * const redis = container({
 *   image: 'redis:7',
 *   port: 6379,
 *   ready: { type: 'exec', command: ['redis-cli', 'ping'] },
 *   expose: { url: ({ host, port }) => `redis://${host}:${port}` },
 * });
 * // The project's own application, built from its Dockerfile:
 * container({ build: { context: '.' }, port: 3000, ready: { type: 'http', path: '/health' } });
 * // A proxy that must reach a listener on the host, on a fixed host port:
 * container({
 *   image: 'nginx:stable-alpine',
 *   network: 'host',
 *   port: 80,
 *   binds: { './proxy.conf': '/etc/nginx/templates/default.conf.template:ro' },
 * });
 * ```
 */
export function container<const Extra extends string = never>(
  options: ContainerOptions<Extra>,
): Resource<ContainerOutputs<Extra>>;
export function container(options: ContainerOptions): Resource {
  if ((options.image === undefined) === (options.build === undefined))
    throw new Error('A container needs exactly one of image and build');
  if (options.build !== undefined && options.pull !== undefined)
    throw new Error('pull applies to an image, not to build');
  if (options.hostPort !== undefined && options.port === undefined)
    throw new Error('hostPort requires port');
  checkHostOptions(options);
  const extra = Object.keys(options.expose ?? {});
  const clash = extra.find((name) => reserved.includes(name));
  if (clash) throw new Error(`Container output "${clash}" is reserved`);
  return {
    kind: 'container',
    provider: provider([...reserved, ...extra], options),
    config: options,
    inputs: options.env ?? {},
  };
}
