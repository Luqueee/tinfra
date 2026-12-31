import type { Provider, Resource } from '..';

/**
 * Infrastructure that already exists: staging, a shared database, a service someone else runs.
 *
 * Tinfra never starts, resets or removes it, and does not check that it is reachable.
 *
 * @param outputs - The outputs to expose, by name; they may hold secrets, so never log them.
 * @returns A borrowed resource that exposes exactly these outputs; use it wherever the owned
 * resource it stands in for would be used, for example in `tinfra.with({ db: external({ url }) })`.
 * @example
 * ```ts
 * const db = external({ url: process.env.DATABASE_URL ?? '' });
 * ```
 */
export function external<const O extends Record<string, string>>(
  outputs: O,
): Resource<{ readonly [K in keyof O]: string }, O> {
  const provider: Provider<O, { readonly [K in keyof O]: string }> = {
    kind: 'external',
    ownership: 'borrowed',
    outputs: Object.keys(outputs),
    async acquire(config) {
      return { outputs: config, ready: async () => {}, release: async () => {} };
    },
  };
  return { kind: 'external', provider, config: outputs, inputs: {} };
}
