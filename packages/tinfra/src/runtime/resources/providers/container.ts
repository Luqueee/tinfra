import type { Resource } from '..';
import { provider } from './container-provider';
import type { ContainerOptions, ContainerOutputs, Endpoints } from './container-options';
import { checkDeclaration } from './container-host-options';

/**
 * A container that Tinfra starts for the session and removes afterwards.
 *
 * It needs the `containers` capability (`tinfra.use(docker())`, or `capabilities.containers` in
 * `withSession`); without it the session fails with a message that says so. The container is
 * labelled with `tinfra.session` and `tinfra.resource`, and removed even when the session fails.
 *
 * @typeParam Extra - Names of the outputs declared in `expose`.
 * @typeParam E - The declared endpoints, with their protocols.
 * @param options - Image or Dockerfile build, endpoints, mounts, environment, readiness and derived
 * outputs.
 * @returns A resource with one output per endpoint and per `expose` key, and no other.
 * @throws If an option is unknown, not exactly one of `image` and `build` is given, an endpoint,
 * mount, capability or `stopTimeoutMs` holds an invalid value, an output is called `client` or
 * `clients`, or a probe or `expose` key could mean more than one port.
 * @remarks Pinned host ports collide across concurrent sessions; the default random port does not.
 * With `network: 'host'` nothing is published: endpoints are reached on 127.0.0.1 at their own port.
 * @example
 * ```ts
 * const redis = container({
 *   image: 'redis:7',
 *   endpoints: { url: { protocol: 'redis', port: 6379 } },
 *   ready: { type: 'exec', command: ['redis-cli', 'ping'] },
 *   expose: { url: ({ host, port }) => `redis://${host}:${port}` },
 * });
 * // The project's own application, built from its Dockerfile; `url` is `http://127.0.0.1:<port>`:
 * container({
 *   build: { context: '.' },
 *   endpoints: { url: { protocol: 'http', port: 3000 } },
 *   ready: { type: 'http', path: '/health' },
 * });
 * // A proxy that must reach a listener on the host, on a fixed host port:
 * container({
 *   image: 'nginx:stable-alpine',
 *   network: 'host',
 *   endpoints: { url: { protocol: 'http', port: 80 } },
 *   mounts: [
 *     {
 *       type: 'bind',
 *       source: './proxy.conf',
 *       target: '/etc/nginx/templates/default.conf.template',
 *       readOnly: true,
 *     },
 *   ],
 * });
 * ```
 */
export function container<
  const Extra extends string = never,
  const E extends Endpoints | undefined = undefined,
>(
  options: ContainerOptions<Extra, E>,
): Omit<Resource<ContainerOutputs<Extra, E>, ContainerOptions<Extra, E>>, 'endpoints'> & {
  readonly endpoints: { readonly [K in keyof E & string]: E[K & keyof E] };
  readonly provider: { readonly ownership: 'owned' };
  readonly isolation?: never;
};
export function container(options: ContainerOptions): Resource {
  checkDeclaration(options);
  return {
    kind: 'container',
    provider: provider(options),
    config: options,
    inputs: options.env ?? {},
    endpoints: options.endpoints ?? {},
  };
}
