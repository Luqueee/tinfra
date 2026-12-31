import { createServer } from 'node:net';
import { Effect } from 'effect';
import { TinfraError } from '../../errors';
import type { Lease, Provider, Resource } from '..';

const placeholder = '{port}';
const variableName = /^[A-Za-z_]\w*$/;
// Only what `String` of a port gives: `Number` alone would also read `0x50`, `8e1` or blanks.
const decimalPort = /^[1-9]\d{0,4}$/;

export function invalidListen(message: string): TinfraError {
  return new TinfraError('invalid_binding', message);
}

/** Whether `port` is a TCP port number. */
export function isPort(port: number): boolean {
  return Number.isInteger(port) && port > 0 && port <= 65_535;
}

/** The port a referenced output holds, or `NaN` when it is not written as one. */
export function parsePort(text: string): number {
  return decimalPort.test(text) ? Number(text) : Number.NaN;
}

function isPortReference(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'type') === 'tinfra.ref' &&
    Reflect.get(value, 'output') === 'port'
  );
}

function checkListenPort(port: unknown): void {
  if (typeof port === 'number') {
    if (!isPort(port)) throw invalidListen('`listen.port` must be an integer from 1 to 65535');
  } else if (!isPortReference(port))
    throw invalidListen('`listen.port` takes a number or a reference to a `port` output');
}

function checkListenEnv(env: unknown): void {
  if (typeof env !== 'string' || !variableName.test(env))
    throw invalidListen('`listen.env` must be the name of an environment variable');
}

/** Rejects a `listen` that the types would reject too, or that names no usable variable or port. */
export function checkListen(listen: unknown): void {
  if (typeof listen !== 'object' || listen === null || Array.isArray(listen))
    throw invalidListen('`listen` must be an object');
  if (Object.keys(listen).some((key) => key !== 'env' && key !== 'port'))
    throw invalidListen('`listen` takes only `env` and `port`');
  const env: unknown = Reflect.get(listen, 'env');
  const port: unknown = Reflect.get(listen, 'port');
  if (env === undefined && port === undefined)
    throw invalidListen('`listen` needs `env` or `port`');
  if (env !== undefined) checkListenEnv(env);
  if (port !== undefined) checkListenPort(port);
}

/** Whether any string holds the `{port}` placeholder. */
export function wantsPort(values: Iterable<string>): boolean {
  for (const value of values) if (value.includes(placeholder)) return true;
  return false;
}

/** Replaces every `{port}` in `value`. */
export function fillPort(value: string, port: number): string {
  return value.replaceAll(placeholder, String(port));
}

/** A loopback port that is free now; another process can still take it before the caller binds it. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => (port > 0 ? resolve(port) : reject(new Error('No free loopback port'))));
    });
  });
}

/** Checks a fixed port before spawning; the socket is released before the child can bind it. */
export function checkPort(port: number) {
  return Effect.callback<void, unknown>((resume) => {
    const server = createServer();
    server.once('error', (error) => resume(Effect.fail(error)));
    server.listen(port, '127.0.0.1', () => {
      server.close((error) => resume(error ? Effect.fail(error) : Effect.void));
    });
    // Wait for the pending listen callback to close the socket even when interrupted.
    return Effect.callback<void>((done) => {
      server.once('close', () => done(Effect.void));
      server.once('error', () => done(Effect.void));
    });
  });
}

const provider: Provider<undefined, { port: string }> & { readonly ownership: 'owned' } = {
  kind: 'port',
  ownership: 'owned',
  outputs: ['port'],
  async acquire() {
    const lease: Lease<{ port: string }> = {
      outputs: { port: String(await freePort()) },
      async ready() {},
      async release() {},
    };
    return lease;
  },
};

/**
 * A free loopback port, chosen before anything that needs it starts.
 *
 * Use it when a port must be known by something that starts earlier than the process that listens
 * on it: put `ref(reserved, 'port')` in the `env` of the earlier one, and pass a `ref` to it as the
 * `listen.port` of the service. Another process can still take the port before the service binds
 * it; the service checks it is free right before it starts.
 *
 * @returns A resource with the output `port`.
 * @example
 * ```ts
 * tinfra
 *   .bind('gatewayPort', port())
 *   .bind('gateway', ({ gatewayPort }) =>
 *     service({
 *       command: ['./gateway'],
 *       listen: { env: 'PORT', port: ref(gatewayPort, 'port') },
 *       ready: { type: 'tcp' },
 *     }));
 * ```
 */
function reservedPort(): Resource<{ port: string }, undefined> & {
  readonly endpoints?: never;
  readonly provider: { readonly ownership: 'owned' };
  readonly isolation?: never;
} {
  return { kind: 'port', provider, config: undefined, inputs: {} };
}

export { reservedPort as port };
