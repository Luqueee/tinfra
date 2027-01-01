// A worker: loads the configuration again and gets only the connection from its parent, on stdin.
import { createInterface } from 'node:readline';
import { askHost } from '../../../../../src/runtime/execution/runners/exchange';
import { fixture } from './project';

const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const { value: connection } = await input.next();
const { project } = fixture(process.cwd());
const names = ['api', 'own', 'who'] as const;
const outputs = await askHost(String(connection), names);
const session = await project.runtime.session(names, { outputs });
const test = await session.test(names);
const { api, own, who } = test.values;
const pid = async (url: string) => Number(await (await fetch(url)).text());
process.stdout.write(
  `${JSON.stringify({ outputs, who, api: await pid(api.url), own: await pid(own.url) })}\n`,
);
// Stays up until the parent has seen both workers.
await input.next();
await test.close();
await session.close();
process.exit(0);
