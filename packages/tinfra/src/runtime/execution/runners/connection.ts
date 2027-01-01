const name = 'TINFRA_CONNECTION';

// Taken out of the environment while the adapter loads, before any code of a test starts a process:
// no application may inherit the connection of the run.
const connection = process.env[name];
delete process.env[name];

/** The connection that `tinfra test --runner=<process runner>` handed to this test process. */
export const readConnection = (): string | undefined => connection;
