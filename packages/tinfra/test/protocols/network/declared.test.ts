import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { external } from '../../../src/infrastructure';
import { http } from '../../../src/protocols';
import { check } from '../../../src/protocols/checks/public';
import type { Budget } from '../../../src/protocols/checks/public';
import { bindGenerated } from '../../../src/protocols/clients/http/client/members';
import { httpFaults, network } from '../../../src/protocols/network';
import type { Network } from '../../../src/protocols/network';
import { ref } from '../../../src/runtime/resources';
import { tinfra } from '../../../src/runtime/environment';
import type { Runner } from '../../../src/runtime/environment';
import { upstream } from './proxy/peers';

const borrowed = (url: string) => external({ url }, { endpoints: { url: { protocol: 'http' } } });
const answering = async () =>
  (await upstream((_, response) => response.writeHead(201).end('true'))).url;

/** What `tinfra generate billing` would write, or nothing. */
async function generatedRoot(written: boolean) {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-generated-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  if (!written) return root;
  await mkdir(join(root, 'contracts'));
  await writeFile(
    join(root, 'contracts', 'billing.mjs'),
    `export const format = 1;
export const binding = 'billing';
const ok = { '~standard': { version: 1, vendor: 'test', validate: (value) => ({ value }) } };
const responses = { 201: ok };
const createInvoice = { method: 'POST', path: '/invoices', responses };
const readInvoice = { method: 'GET', path: '/invoices/{id}', input: { path: ok }, responses };
export default { format, binding, contract: { createInvoice, readInvoice } };
`,
  );
  return root;
}

async function generatedBilling(written: boolean) {
  const project = tinfra
    .bind('billing', borrowed(await answering()), {
      client: bindGenerated(),
      allow: { faults: ['createInvoice'] },
    })
    .bind('net', ({ billing }) => network({ services: { billing: ref(billing, 'url') } }));
  return Object.assign(project, { output: await generatedRoot(written) });
}

const post = { method: 'POST', path: '/invoices' } as const;
const calling =
  (url: string) =>
  async ({ id }: { readonly id: string }) => {
    const status = await fetch(`${url}/invoices`, { method: 'POST', headers: { 'x-id': id } }).then(
      (made) => made.status,
      () => 503,
    );
    return new Response(null, { status });
  };
const when = (request: { readonly headers: object }, { id }: { readonly id: string }) =>
  Reflect.get(request.headers, 'x-id') === id;
const broken = (
  net: Network<'billing'>,
  route: { method: string; path: string },
  budget?: Budget,
) =>
  check.resilience({
    faults: httpFaults(net, { when })
      .respond({ ...route, status: 503 })
      .once(),
    run: calling(net.url.billing),
    verify: () => true,
    ...(budget && { budget }),
  });

describe('faults on a borrowed service with a generated client', () => {
  it('may break what is allowed, and nothing else', async () => {
    const project = await generatedBilling(true);
    await project.run({ needs: ['net'] }, async ({ net }) => {
      await expect(broken(net, { method: 'GET', path: '/invoices/7' })).rejects.toThrow(
        'not proven to act only on what binding "billing" allows',
      );
      await expect(broken(net, post)).resolves.toMatchObject({ injections: 1 });
    });
  });

  it('say to generate the contract that is missing', async () => {
    const project = await generatedBilling(false);
    await expect(project.run({ needs: ['net'] }, () => {})).rejects.toThrow(
      'Run tinfra generate billing',
    );
  });
});

/** A project with `outer` limits that includes one with `inner` limits. */
const included = async (inner: Budget, outer: Budget) => {
  const url = await answering();
  const billing = tinfra
    .configure({ limits: inner })
    .bind('billing', borrowed(url), {
      client: http.bind(http.define({ createInvoice: { ...post, responses: {} } })),
      allow: { faults: ['createInvoice'] },
    })
    .bind('net', ({ billing: target }) => network({ services: { billing: ref(target, 'url') } }));
  return tinfra.configure({ limits: outer }).include('shop', billing);
};

describe('the limits of an included project', () => {
  it.each([
    ['limits of the project included as "shop" allow 5', { maxInjections: 5 }, {}],
    [
      'limits of the project included as "shop" allow 5',
      { maxInjections: 5 },
      { maxInjections: 8 },
    ],
    ['limits of the project allow 3', { maxInjections: 5 }, { maxInjections: 3 }],
  ])('stay with its bindings: %s', async (named, inner, outer) => {
    const project = await included(inner, outer);
    await project.run({ needs: ['shop-net'] }, async ({ 'shop-net': net }) => {
      await expect(broken(net, post, { maxInjections: 10 })).rejects.toThrow(named);
    });
  });
});

/** Runs the only test of a project by hand, as a runner with a signal of its own would. */
async function inTest(limits: Budget, body: (signal: AbortSignal) => Promise<void>) {
  const bodies: Parameters<Runner['test']>[2][] = [];
  const hooks: (() => unknown)[] = [];
  const declare = (_name: string, _options: object, fn: Parameters<Runner['test']>[2]) =>
    void bodies.push(fn);
  const test = tinfra.configure({ limits }).test({
    test: Object.assign(declare, { skip: declare, only: declare }),
    connection: () => undefined,
    afterAll: (fn) => void hooks.push(fn),
  });
  test('checks', { needs: [] }, (_, { signal }) => body(signal));
  for (const run of bodies) await run({ signal: new AbortController().signal });
  for (const hook of hooks) await hook();
}

const repeated = (signal?: AbortSignal) =>
  check.idempotency({
    run: () => new Response(null, { status: 201 }),
    verify: () => true,
    budget: { maxScenarios: 10 },
    ...(signal && { signal }),
  });

describe('the limits of the project of a test', () => {
  it('cap a check without faults that is given its signal, each project its own', async () => {
    await Promise.all(
      [2, 3].map((maxScenarios) =>
        inTest({ maxScenarios }, async (signal) => {
          await expect(repeated(signal)).rejects.toThrow(
            `the limits of the project allow ${maxScenarios}`,
          );
          await expect(repeated()).resolves.toMatchObject({ verdict: 'passed' });
        }),
      ),
    );
  });
});
