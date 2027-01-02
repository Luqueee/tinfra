import { describe, expect, it, onTestFinished } from 'vitest';
import { external } from '../../../src/infrastructure';
import { http } from '../../../src/protocols';
import { check } from '../../../src/protocols/checks/public';
import { httpFaults, network } from '../../../src/protocols/network';
import type { Network } from '../../../src/protocols/network';
import { tinfra } from '../../../src/runtime/environment';
import { ref } from '../../../src/runtime/resources';
import { schema } from '../clients/http/operation/fixtures';
import { upstream } from './proxy/peers';

const ok = schema<unknown, true>((value) => (value === true ? true : undefined));
const contract = http.define({
  createInvoice: { method: 'POST', path: '/invoices', responses: { 201: ok } },
});

/** A borrowed billing service and an owned ledger, directly or behind forwarding networks. */
async function declared(fresh: 'suite' | 'test' = 'test') {
  const { url } = await upstream((_, response) => response.writeHead(201).end('true'));
  const billing = external({ url }, { endpoints: { url: { protocol: 'http' } } });
  const base = tinfra.bind('billing', billing, {
    client: http.bind(contract),
    allow: { faults: ['createInvoice'] },
    limits: { maxInjections: 5 },
  });
  const inner = base.bind(
    'inner',
    ({ billing: target }) => network({ services: { billing: ref(target, 'url'), ledger: url } }),
    { fresh },
  );
  return { base, inner, url };
}

type Services = Network<'billing' | 'ledger'>;

/** What a check may do to the borrowed service, and to the owned one beside it. */
async function guarded(net: Services) {
  const run = async () =>
    new Response(null, {
      status: (await fetch(`${net.url.billing}/invoices`, { method: 'POST' })).status,
    });
  const broken = (service: 'billing' | 'ledger', path: string, maxInjections = 1) =>
    check.resilience({
      faults: httpFaults(net, { when: () => true })
        .respond({ service, method: 'POST', path, status: 503 })
        .once(),
      run,
      verify: () => true,
      budget: { maxInjections },
    });
  await expect(broken('billing', '/refunds')).rejects.toThrow(
    'not proven to act only on what binding "billing" allows',
  );
  await expect(broken('billing', '/invoices', 10)).rejects.toThrow(
    'limits of binding "billing" allow 5',
  );
  await expect(broken('billing', '/invoices')).resolves.toMatchObject({ injections: 1 });
  // The owned service beside it needs no grant.
  const owned = httpFaults(net, { when: () => true }).respond({
    service: 'ledger',
    path: '/refunds',
    status: 503,
  });
  await expect(
    owned.once().during(() => fetch(`${net.url.ledger}/refunds`).then(({ status }) => status)),
  ).resolves.toBe(503);
}

describe('what was declared about a borrowed service behind forwarding networks', () => {
  it('holds for a direct reference', async () => {
    const { base, url } = await declared();
    const project = base.bind('net', ({ billing }) =>
      network({ services: { billing: ref(billing, 'url'), ledger: url } }),
    );
    await project.run({ needs: ['net'] }, ({ net }) => guarded(net));
  });

  it('holds through one network, also beside a service that is not borrowed', async () => {
    const { inner } = await declared();
    const project = inner.bind('net', ({ inner: behind }) =>
      network({
        services: { billing: ref(behind, 'billing'), ledger: ref(behind, 'ledger') },
      }),
    );
    await project.run({ needs: ['net'] }, ({ net }) => guarded(net));
  });

  it('holds through two networks', async () => {
    const { inner } = await declared();
    const project = inner
      .bind('middle', ({ inner: behind }) =>
        network({
          services: { billing: ref(behind, 'billing'), ledger: ref(behind, 'ledger') },
        }),
      )
      .bind('net', ({ middle }) =>
        network({
          services: { billing: ref(middle, 'billing'), ledger: ref(middle, 'ledger') },
        }),
      );
    await project.run({ needs: ['net'] }, ({ net }) => guarded(net));
  });

  it.each([
    ['"billing" from its host', 'billing', 'test', true],
    ['an inner network of its own worker', 'inner', 'test', true],
    ['an inner network that the suite has open', 'inner', 'suite', false],
    ['an inner network that the suite of a worker has open', 'inner', 'suite', true],
  ] as const)('holds for a network of one test, with %s', async (_, through, fresh, hosted) => {
    const { inner, url } = await declared(fresh);
    const project = inner.bind(
      'net',
      ({ billing, inner: behind }) =>
        network({
          services: {
            billing: through === 'inner' ? ref(behind, 'billing') : ref(billing, 'url'),
            ledger: url,
          },
        }),
      { fresh: 'test' },
    );
    const host = hosted ? await project.runtime.host(['net']) : undefined;
    if (host) onTestFinished(() => host.close());
    const session = await project.runtime.session(
      ['net'],
      host ? { connection: host.connection } : {},
    );
    onTestFinished(() => session.close());
    const suite = await session.suite(['net']);
    const test = await suite.test(['net']);
    onTestFinished(() => test.close());
    await guarded(test.values.net);
  });
});
