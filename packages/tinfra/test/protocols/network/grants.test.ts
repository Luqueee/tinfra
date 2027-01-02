import { fits } from '../../../src/protocols/network/faults/rule';
import { describe, expect, it } from 'vitest';
import { external } from '../../../src/infrastructure';
import { http } from '../../../src/protocols';
import { check, CheckError } from '../../../src/protocols/checks/public';
import type { Budget } from '../../../src/protocols/checks/public';
import { httpFaults, network } from '../../../src/protocols/network';
import type { HttpFaults } from '../../../src/protocols/network';
import { ref } from '../../../src/runtime/resources';
import { tinfra } from '../../../src/runtime/environment';
import { failure } from '../checks/fakes';
import { schema } from '../clients/http/operation/fixtures';
import { upstream } from './proxy/peers';

const ok = schema<unknown, true>((value) => (value === true ? true : undefined));
const contract = http.define({
  createInvoice: { method: 'POST', path: '/invoices', responses: { 201: ok } },
  readInvoice: { method: 'GET', path: '/invoices/{id}', responses: { 200: ok } },
});

interface Declared {
  readonly allow?: { readonly faults: readonly string[] };
  readonly limits?: Budget;
}

const borrowed = (url: string) => external({ url }, { endpoints: { url: { protocol: 'http' } } });

/** A billing service that Tinfra borrows, behind a network, as a project declares it. */
async function billing(
  declared: Declared,
  project: Budget = {},
  operations: Parameters<typeof http.bind>[0] = contract,
) {
  const { url } = await upstream((_, response) => response.writeHead(201).end('true'));
  return tinfra
    .configure({ limits: project })
    .bind('billing', borrowed(url), { client: http.bind(operations), ...declared })
    .bind('net', ({ billing: target }) => network({ services: { billing: ref(target, 'url') } }));
}

const granted = { allow: { faults: ['createInvoice'] } };
const when = (request: { readonly headers: object }, { id }: { readonly id: string }) =>
  Reflect.get(request.headers, 'x-id') === id;

/** One call of the operation that may be broken, and one of the other, maybe as someone else. */
const app =
  (url: string, other: boolean | string = false) =>
  async ({ id }: { readonly id: string }) => {
    const headers = { 'x-id': id };
    // An application answers 503 when it cannot reach the service.
    const status = await fetch(`${url}/invoices`, { method: 'POST', headers }).then(
      (made) => made.status,
      () => 503,
    );
    const as = typeof other === 'string' ? { 'x-id': other } : headers;
    if (other) await (await fetch(`${url}/invoices/7`, { headers: as })).arrayBuffer();
    return new Response(null, { status });
  };

const refusing = (net: Parameters<typeof httpFaults<'billing'>>[0]) =>
  httpFaults(net, { when }).respond({ operation: contract.createInvoice, status: 503 });

/** Checks `faults` of the borrowed service and counts the work that was started. */
async function checked(
  declared: Declared,
  choose: (faults: HttpFaults<'billing'>) => Parameters<typeof check.resilience>[0]['faults'],
  options: {
    readonly budget?: Budget;
    readonly project?: Budget;
    readonly other?: boolean | string;
    readonly operations?: Parameters<typeof http.bind>[0];
  } = {},
) {
  const project = await billing(declared, options.project, options.operations);
  return project.run({ needs: ['net'] }, async ({ net }) => {
    const work: string[] = [];
    const run = app(net.url.billing, options.other);
    const ran = check.resilience({
      faults: choose(httpFaults(net, { when })),
      given: () => void work.push('given'),
      run: (context) => (work.push('run'), run(context)),
      verify: () => true,
      ...(options.budget && { budget: options.budget }),
    });
    const outcome = await ran.then(
      (report) => ({ report, message: '' }),
      (error: unknown) => ({
        report: CheckError.is(error) ? error.report : undefined,
        message: String(error),
      }),
    );
    return { ...outcome, work };
  });
}

const route = { method: 'POST', path: '/invoices' } as const;

describe('faults on a borrowed target', () => {
  it.each([{}, { limits: { maxInjections: 5 } }])(
    'are refused before any work without a grant (%o)',
    async (declared) => {
      const got = await checked(declared, (faults) =>
        faults.respond({ ...route, status: 503 }).once(),
      );
      expect(got.message).toContain('Binding "billing" is borrowed and allows no fault');
      expect(got.work).toEqual([]);
    },
  );

  it.each([
    ['its operation', { operation: contract.createInvoice }],
    ['the method and path of it', route],
  ])('may break an allowed one, selected by %s', async (_, selected) => {
    const got = await checked(granted, (faults) =>
      faults.respond({ ...selected, status: 503 }).once(),
    );
    expect(got.report).toMatchObject({ verdict: 'passed', injections: 1 });
  });

  it.each([
    ['another operation', { operation: contract.readInvoice }],
    ['a method alone', { method: 'POST' }],
    ['a route of no operation', { method: 'POST', path: '/refunds' }],
  ])('refuse %s before any work', async (_, selected) => {
    const got = await checked(granted, (faults) =>
      faults.respond({ ...selected, status: 503 }).once(),
    );
    expect(got.message).toContain('not proven to act only on what binding "billing" allows');
    expect(got.work).toEqual([]);
  });

  it('are refused by `during` too, before the action', async () => {
    const project = await billing({});
    await project.run({ needs: ['net'] }, async ({ net }) => {
      let ran = false;
      await expect(
        refusing(net)
          .once()
          .during(() => void (ran = true)),
      ).rejects.toThrow('allows no fault');
      expect(ran).toBe(false);
    });
  });

  it('break only the allowed calls of a catalog, and say which were left', async () => {
    const got = await checked(granted, (faults) => faults, { other: true });
    expect(got.message).toContain('billing GET /invoices/:id');
    expect(got.report).toMatchObject({ verdict: 'incomplete' });
    // Each fault of a catalog is named by what it breaks.
    expect(got.report?.scenarios.map(({ name }) => name)).toContain(
      'scenario: fault 3 (respond 503 billing POST /invoices)',
    );
  });

  it('never let generated input reach it', async () => {
    const project = await billing(granted);
    await project.run({ needs: ['net'] }, async ({ net }) => {
      const error = await failure(
        check.resilience({
          faults: refusing(net).once(),
          vary: { count: 1, seed: 1 },
          input: { total: 1 },
          run: app(net.url.billing),
          verify: () => true,
        }),
      ).catch(String);
      expect(error).toContain('`vary` sends generated input');
      // A count of zero generates nothing.
      await expect(
        check.resilience({
          faults: refusing(net).once(),
          vary: { count: 0, seed: 1 },
          input: { total: 1 },
          run: app(net.url.billing),
          verify: () => true,
        }),
      ).resolves.toMatchObject({ verdict: 'passed' });
    });
  });

  it('lose the grant when the binding is redefined', async () => {
    const { url } = await upstream((_, response) => response.writeHead(201).end('true'));
    const moved = (await billing(granted)).with({ billing: borrowed(url) });
    await moved.run({ needs: ['net'] }, async ({ net }) => {
      await expect(
        refusing(net)
          .once()
          .during(() => {}),
      ).rejects.toThrow('allows no fault');
    });
  });
});

describe('what a grant is read against', () => {
  it.each([
    ['a fixed query', '/invoices?dryRun=true', '/invoices'],
    ['a parameter inside a segment', '/v{version}/invoices', '/v1/invoices'],
    ['a parameter before an extension', '/{name}.json', '/invoices.json'],
  ])('match a declared path with %s', async (_, declared, path) => {
    const operations = http.define({
      createInvoice: { method: 'POST', path: declared, responses: { 201: ok } },
    });
    const got = await checked(
      granted,
      (faults) => faults.respond({ method: 'POST', path, status: 503 }).once(),
      { operations },
    );
    // `app` calls `/invoices`: what another path allows is granted, and then acts on nothing.
    expect(got.message).not.toContain('not proven');
  });

  it('refuse a path that an operation with an extension also fits', async () => {
    const operations = http.define({
      createInvoice: { method: 'POST', path: '/invoices/{id}', responses: { 201: ok } },
      voidInvoice: { method: 'POST', path: '/invoices/{id}.json', responses: { 201: ok } },
    });
    const got = await checked(
      granted,
      (faults) => faults.respond({ method: 'POST', path: '/invoices/7.json', status: 503 }).once(),
      { operations },
    );
    expect(got.message).toContain('not proven to act only on what binding "billing" allows');
  });

  it('leave a call that `when` excludes out of what the check covers', async () => {
    const got = await checked(granted, (faults) => faults, { other: 'another scenario' });
    expect(got.report).toMatchObject({ verdict: 'passed' });
  });

  it.each([
    ['its operation', { operation: { method: 'POST', path: 'invoices' } }],
    ['the method and path of it', route],
  ])('read a declared path without a slash, selected by %s', async (_, selected) => {
    const createInvoice = { method: 'POST', path: 'invoices', responses: { 201: ok } } as const;
    const operations = http.define({ createInvoice });
    const got = await checked(
      granted,
      (faults) => faults.respond({ ...selected, status: 503 }).once(),
      { operations },
    );
    expect(got.report).toMatchObject({ verdict: 'passed', injections: 1 });
  });
});

const once = (faults: HttpFaults<'billing'>) => faults.respond({ ...route, status: 503 }).once();

describe('limits', () => {
  const five = { ...granted, limits: { maxInjections: 5 } };

  it.each([
    ['binding "billing"', five, {}],
    ['the project', granted, { maxInjections: 5 }],
    ['binding "billing"', five, { maxInjections: 50 }],
  ])('refuse a check that asks for more than %s allows', async (named, declared, project) => {
    const got = await checked(declared, once, { project, budget: { maxInjections: 10 } });
    expect(got.message).toContain(`limits of ${named} allow 5`);
    expect(got.work).toEqual([]);
  });

  it('are per check, and end one that reaches them as incomplete', async () => {
    const project = await billing({ ...granted, limits: { maxInjections: 1 } });
    await project.run({ needs: ['net'] }, async ({ net }) => {
      const run = (faults: Parameters<typeof check.resilience>[0]['faults']) =>
        check.resilience({ faults, run: app(net.url.billing), verify: () => true });
      for (const _ of [1, 2])
        await expect(run(refusing(net).once())).resolves.toMatchObject({ injections: 1 });
      const error = await failure(run(httpFaults(net, { when })));
      expect(error.report.verdict).toBe('incomplete');
      expect(error.message).toContain('maxInjections 1 (limits of binding "billing") reached');
    });
  });

  it('need no grant on a target that Tinfra owns', async () => {
    const { url } = await upstream((_, response) => response.writeHead(201).end('true'));
    const project = tinfra
      .bind('inner', network({ services: { billing: url } }))
      .bind('net', ({ inner }) => network({ services: { billing: ref(inner, 'billing') } }));
    await project.run({ needs: ['net'] }, async ({ net }) => {
      await expect(
        check.resilience({
          faults: refusing(net).once(),
          run: app(net.url.billing),
          verify: () => true,
        }),
      ).resolves.toMatchObject({ verdict: 'passed' });
    });
  });
});

it('matches several parameters in one segment without trying every split', () => {
  const declared = '/{year}-{month}-{day}-{slug}.json';
  const long = `/${'x-'.repeat(600)}x`;
  const started = performance.now();
  expect(fits(declared, `${long}.txt`)).toBe(false);
  expect(performance.now() - started).toBeLessThan(1000);
  expect(fits(declared, `${long}.json`)).toBe(true);
  expect(fits(declared, '/2026-01-02-a.json')).toBe(true);
  expect(fits(declared, '/2026-01-a.json')).toBe(false);
});
