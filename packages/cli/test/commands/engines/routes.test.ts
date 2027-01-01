import { ref, tinfra } from 'tinfra';
import { docker } from 'tinfra/engines';
import { container, service } from 'tinfra/resources';
import { expect, it } from 'vitest';

// Answers with its name and with what the addresses it was given answer.
const server = `
const targets = Object.entries(process.env).filter(([key]) => key.startsWith('CALL_'));
require('node:http').createServer(async (request, response) => {
  const heard = await Promise.all(targets.map(async ([, url]) => (await fetch(url)).text()));
  response.end([process.env.NAME, ...heard].join(' '));
}).listen(process.env.PORT, '127.0.0.1');
`;
const ready = { type: 'http', path: '/' } as const;
const local = (name: string, env: Parameters<typeof service>[0]['env']) =>
  service({
    command: [process.execPath, '-e', server],
    listen: { env: 'PORT' },
    env: { ...env, NAME: name },
    ready,
  });

const billing = local('process', {});
const ledger = container({
  image: 'nginx:alpine',
  endpoints: { url: { protocol: 'http', port: 80 } },
  ready,
});
const checkout = local('checkout', {
  CALL_BILLING: ref(billing, 'url'),
  CALL_LEDGER: ref(ledger, 'url'),
});
// On the network of the host nothing is published: its `ready` is the request it has to make.
const inside = container({
  image: 'alpine:3.22',
  network: 'host',
  command: ['sh', '-c', 'trap "exit 0" TERM; sleep 600 & wait'],
  env: { BILLING: ref(billing, 'url'), LEDGER: ref(ledger, 'url') },
  ready: {
    type: 'exec',
    command: ['sh', '-c', 'wget -qO- "$BILLING" && wget -qO- "$LEDGER" | grep -q nginx'],
  },
});

const bridged = container({
  image: 'alpine:3.22',
  command: ['sleep', '600'],
  env: { LEDGER: ref(ledger, 'url') },
  ready: { type: 'exec', command: ['true'] },
});

const t = tinfra
  .use(docker())
  .bind('billing', billing)
  .bind('ledger', ledger)
  .bind('checkout', checkout)
  .bind('inside', inside)
  .bind('bridged', bridged);

it('gives a process the address of a process and of a container', async () => {
  const heard = await t.run({ needs: ['checkout'] }, async ({ checkout: app }) =>
    (await fetch(app.url)).text(),
  );
  expect(heard).toContain('checkout process <!DOCTYPE html>');
}, 180_000);

it('reaches a process and a container from a container on the network of the host', async () => {
  await expect(t.run({ needs: ['inside'] }, () => 'reached')).resolves.toBe('reached');
}, 180_000);

it('refuses to start a bridged container that would receive an address of the host', async () => {
  await expect(t.run({ needs: ['bridged'] }, () => 'ran')).rejects.toMatchObject({
    id: 'bridged',
    cause: { code: 'unreachable_address' },
  });
}, 180_000);
