// A run host or a worker in its own process, so that a test can kill it.
import { createInterface } from 'node:readline';
import { Client } from 'pg';
import { sharedProject } from './shared-host-project';

const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const project = sharedProject(process.cwd());

if (process.argv[2] === 'host') {
  await project.runtime.host(['db'], { preload: ['db'] });
  process.stdout.write('ready\n');
  await input.next();
} else {
  const { value: connection } = await input.next();
  const session = await project.runtime.session(['db'], { connection: String(connection) });
  const test = await session.test(['db']);
  const client = new Client({ connectionString: test.values.db.url });
  await client.connect();
  await client.query('CREATE TABLE written (pid integer)');
  await client.query('INSERT INTO written VALUES ($1)', [process.pid]);
  const { rows } = await client.query<{ pid: number }>('SELECT pid FROM written');
  await client.end();
  const database = new URL(test.values.db.url).pathname;
  process.stdout.write(`${JSON.stringify({ database, rows: rows.map((row) => row.pid) })}\n`);
  await input.next();
  await test.close();
  await session.close();
}
process.exit(0);
