/**
 * A process that starts Compose stacks: `<mode> <session...>`. All sessions but the last start at
 * once, the last one afterwards. `hold` keeps them until it is killed, `stop` stops them, `cancel`
 * cancels them while they start. `TOPOLOGY_ENV` is the environment their `.env` would give, as a query.
 */
import { start, stop } from '../../../../../src/infrastructure/engines/compose/stack/lifetime';
import type { Topology } from '../../../../../src/sources/compose/topology';

const [mode = '', ...sessions] = process.argv.slice(2);
const names = ['one', 'two'];
const text = `services:\n${names.map((name) => `  ${name}:\n    image: busybox:1.36\n    command: ['sleep', '600']\n`).join('')}`;
const topology: Topology = {
  files: [{ name: 'compose.yaml', text }],
  env: Object.fromEntries(new URLSearchParams(process.env.TOPOLOGY_ENV)),
  services: Object.fromEntries(
    names.map((name) => [
      name,
      {
        name,
        image: 'busybox:1.36',
        ports: [],
        environment: {},
        dependsOn: [],
        healthcheck: false,
        hints: {},
      },
    ]),
  ),
};
const signal = mode === 'cancel' ? AbortSignal.timeout(300) : new AbortController().signal;
const begin = (session: string) => start(topology, session, signal);

try {
  const stacks = await Promise.all(sessions.slice(0, -1).map(begin));
  stacks.push(await begin(sessions.at(-1) ?? ''));
  if (mode === 'hold') {
    process.stdout.write('up\n');
    // Only keeps the process alive until the test kills it.
    setInterval(() => {}, 1000);
  } else for (const stack of stacks) await stop(stack);
} catch (error) {
  if (!signal.aborted) throw error;
  process.stdout.write('cancelled\n');
}
