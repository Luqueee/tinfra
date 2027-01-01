const name = 'TINFRA_CONNECTION';

// `node --test` gets it in the environment: taken out while the adapter loads, before any code of a
// test starts a process, because no application may inherit the connection of the run.
const inherited = process.env[name];
delete process.env[name];

// `bun test` gets it from a preload, which may run after a preload of the project loaded the adapter.
const handed = Symbol.for('tinfra.connection');

/** The connection that `tinfra test --runner=<process runner>` handed to this test process. */
export const readConnection = (): string | undefined => {
  const value: unknown = Reflect.get(globalThis, handed);
  return typeof value === 'string' ? value : inherited;
};
