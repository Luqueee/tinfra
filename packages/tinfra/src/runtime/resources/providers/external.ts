import { TinfraError } from '../../errors';
import { checkEndpointMetadata } from '..';
import type { Provider, Resource } from '..';

/**
 * Infrastructure that already exists: staging, a shared database, a service someone else runs.
 *
 * Tinfra never starts, resets or removes it, and does not check that it is reachable.
 *
 * @param outputs - The outputs to expose, by name; they may hold secrets, so never log them.
 * @param options - `endpoints` says what is spoken at some of those outputs, so that typed client
 * factories can use them. It is not probed, and a URL without it proves no protocol.
 * @returns A borrowed resource that exposes exactly these outputs; use it wherever the owned
 * resource it stands in for would be used, for example in `tinfra.with({ db: external({ url }) })`.
 * @throws A `TinfraError` with code `invalid_options` if `endpoints` names something that is not one
 * of the outputs, or gives it anything but a protocol.
 * @example
 * ```ts
 * const db = external({ url: process.env.DATABASE_URL ?? '' });
 * const api = external({ url: 'https://api.test' }, { endpoints: { url: { protocol: 'http' } } });
 * ```
 */
export function external<
  const O extends Record<string, string>,
  const E extends Readonly<Record<string, { readonly protocol: string }>> | undefined = undefined,
>(
  outputs: O,
  options?: {
    readonly endpoints?: (E & { readonly [K in Exclude<keyof E, keyof O>]: never }) | undefined;
  },
): Omit<Resource<{ readonly [K in keyof O]: string }, O>, 'endpoints'> & {
  readonly endpoints: { readonly [K in keyof E & string]: E[K & keyof E] };
  readonly provider: { readonly ownership: 'borrowed' };
  readonly isolation?: never;
};
export function external(
  outputs: Record<string, string>,
  options: { readonly endpoints?: Resource['endpoints'] } = {},
): Resource {
  if (options === null || Object.keys(options).some((key) => key !== 'endpoints'))
    throw new TinfraError('invalid_options', 'external() takes only `endpoints` besides outputs');
  const { endpoints } = options;
  checkEndpointMetadata(endpoints, Object.keys(outputs));
  const provider: Provider<Record<string, string>, Record<string, string>> = {
    kind: 'external',
    ownership: 'borrowed',
    outputs: Object.keys(outputs),
    async acquire(config) {
      return { outputs: config, ready: async () => {}, release: async () => {} };
    },
  };
  return { kind: 'external', provider, config: outputs, inputs: {}, endpoints: endpoints ?? {} };
}
