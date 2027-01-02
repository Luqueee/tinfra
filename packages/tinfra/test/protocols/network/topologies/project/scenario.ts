// The resilience test of D07-D08 and D16. It is the same for every topology and knows none.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import type { HttpClient, HttpFaultSeen } from 'tinfra/protocols';
import { http } from 'tinfra/protocols';
import type { Network } from 'tinfra/resources';
import type { Pool } from 'pg';
import { check } from 'tinfra/checks';
import type { Attempt } from 'tinfra/checks';
import type { contract } from './tinfra.config';

interface Fixtures {
  readonly checkout: { readonly url: string; readonly client: HttpClient<typeof contract> };
  readonly billing: { readonly url: string };
  readonly db: { readonly url: string };
  readonly net: Network<'billing'>;
  readonly sql: Pool;
}

interface Row {
  readonly id: number;
  readonly key: string;
  readonly totalCents: number;
  readonly invoiceId?: number;
}

type Observed = Tables & { readonly key: string };
type Reply = Awaited<ReturnType<typeof create>>;

interface Verified {
  readonly attempts: readonly Attempt<Reply, Observed>[];
  readonly result: Reply;
  readonly state: Observed;
  readonly fault?: HttpFaultSeen;
}

const TOTAL = 4200;
const now = () => performance.timeOrigin + performance.now();

type Met = Record<'arrived' | 'left', number> & { readonly point: string };

/** Holds until `of` tests, each in its own worker, have reached `point`; returns when it opened. */
async function meet(point: string, of: number): Promise<Met> {
  const arrived = now();
  const reply = await fetch(`${process.env.TOPOLOGY_MEET}/${point}?of=${of}`, {
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(reply.status, 200);
  return { point, arrived, left: now() };
}

interface Tables {
  readonly invoices: Row[];
  readonly orders: Row[];
}

/** Every row of both tables, never filtered by the expected key (D16). */
async function tables(sql: Pool): Promise<Tables> {
  const columns = 'id, idempotency_key AS key, total_cents AS "totalCents"';
  const invoices = await sql.query<Row>(`SELECT ${columns} FROM invoices ORDER BY id`);
  const orders = await sql.query<Row>(
    `SELECT ${columns}, invoice_id AS "invoiceId" FROM orders ORDER BY id`,
  );
  return { invoices: invoices.rows, orders: orders.rows };
}

/** The rows added since `before`, which must all still be there, unchanged. */
async function added(sql: Pool, before: Tables) {
  const after = await tables(sql);
  assert.deepEqual(after.invoices.slice(0, before.invoices.length), before.invoices);
  assert.deepEqual(after.orders.slice(0, before.orders.length), before.orders);
  return {
    invoices: after.invoices.slice(before.invoices.length),
    orders: after.orders.slice(before.orders.length),
  };
}

const create = ({ checkout }: Fixtures, key: string, signal?: AbortSignal) =>
  checkout.client.createOrder.result(
    { headers: { 'idempotency-key': key }, body: { totalCents: TOTAL } },
    signal ? { signal } : {},
  );

/** The session that owns the containers of this test, read from the database that it published. */
function session(databaseUrl: string): string {
  const filter = `publish=${new URL(databaseUrl).port}`;
  const format = '{{.Label "tinfra.session"}}';
  return execFileSync('docker', ['ps', '--filter', filter, '--format', format]).toString().trim();
}

/** Where this test's requests go, and proof that Checkout was pointed at the proxy. */
async function route({ checkout, billing, db, net }: Fixtures) {
  const health: unknown = await (await fetch(`${checkout.url}/health`)).json();
  assert.deepEqual(health, { billing: net.url.billing });
  assert.notEqual(net.url.billing, billing.url);
  return {
    checkout: checkout.url,
    proxy: net.url.billing,
    billing: billing.url,
    database: db.url,
    session: session(db.url),
  };
}

function record(evidence: object) {
  const line = JSON.stringify({ pid: process.pid, ...evidence });
  appendFileSync(process.env.TOPOLOGY_EVIDENCE ?? '', `${line}\n`);
}

/** In the control one attempt; under the fault, the whole chain of D07-D08. */
function provesRecovery({ attempts, result, state, fault }: Verified) {
  const [first] = attempts;
  const { key } = state;
  assert.deepEqual(state.invoices, [{ id: state.invoices[0]?.id, key, totalCents: TOTAL }]);
  const invoiceId = state.invoices[0]?.id;
  const order = result.expectStatus(201).data;
  assert.equal(order.invoiceId, invoiceId);
  assert.deepEqual(state.orders, [{ id: order.orderId, key, totalCents: TOTAL, invoiceId }]);
  if (!fault) return assert.equal(attempts.length, 1);
  assert.equal(attempts.length, 2);
  assert.deepEqual(first?.kind === 'response' && [first.result.status, first.result.data], [
    502,
    { error: 'billing unavailable' },
  ]);
  // Between the attempts: the same single invoice, and no order.
  assert.deepEqual(first?.state, { key, invoices: state.invoices, orders: [] });
  assert.deepEqual(
    [fault.fault, fault.service, fault.method, fault.path, fault.upstreamStatus, fault.matches],
    // Two calls selected, the lost one and its replay: both went through the proxy.
    ['loseReply', 'billing', 'POST', '/invoices', 201, 2],
  );
}

/** The lost-reply check, through this test's own proxy. `during` runs while the fault is armed. */
function lostReply(
  fixtures: Fixtures,
  during: () => Promise<unknown>,
  ids: string[],
  signal?: AbortSignal,
) {
  const { net, sql } = fixtures;
  const faults = http.faults(net).loseReply({
    service: 'billing',
    method: 'POST',
    path: '/invoices',
    status: 201,
    when: (request, { id }) => request.headers['idempotency-key'] === id,
  });
  return check.resilience({
    cases: { purchase: TOTAL },
    faults: faults.once(),
    ...(signal && { signal }),
    budget: { timeoutMs: 90_000 },
    given: () => tables(sql),
    run: ({ id, signal: running }) => create(fixtures, id, running),
    read: async ({ id, data }) => {
      const rows = await added(sql, data);
      // An invoice without its order: the reply is lost and the fault is still armed.
      if (rows.invoices.length === 1 && rows.orders.length === 0) {
        ids.push(id);
        await during();
      }
      return { key: id, ...rows };
    },
    retryOnce: (attempt) => attempt.kind === 'response' && attempt.result.status === 502,
    verify: (recorded) => provesRecovery(recorded),
  });
}

/** One of the two tests that overlap: it must recover although the third one is cancelled. */
export async function recovers(fixtures: Fixtures, role: string) {
  const urls = await route(fixtures);
  const met: Met[] = [];
  const keys: string[] = [];
  const during = async () => {
    met.push(await meet('lost', 4), await meet('clean', 4), await meet('cancelled', 3));
  };
  const report = await lostReply(fixtures, during, keys);
  assert.equal(report.verdict, 'passed');
  assert.equal(report.injections, 1);
  const rows = await tables(fixtures.sql);
  // The control of the check and the faulted purchase, and nothing of anyone else.
  assert.equal(rows.invoices.length, 2);
  assert.equal(rows.orders.length, 2);
  assert.equal(rows.invoices[1]?.key, keys[0]);
  record({ role, urls, keys: rows.invoices.map(({ key }) => key), met });
}

/** The same check, cancelled while its fault is armed and the other two are still inside theirs. */
export async function cancels(fixtures: Fixtures) {
  const urls = await route(fixtures);
  const met: Met[] = [];
  const keys: string[] = [];
  const controller = new AbortController();
  const reason = new Error('cancelled on purpose');
  const during = async () => {
    met.push(await meet('lost', 4), await meet('clean', 4));
    controller.abort(reason);
  };
  await assert.rejects(lostReply(fixtures, during, keys, controller.signal), reason);
  // Its route is restored: the next purchase gets its reply.
  (await create(fixtures, 'after-cancel')).expectStatus(201);
  met.push(await meet('cancelled', 3));
  const rows = await tables(fixtures.sql);
  assert.deepEqual(rows.invoices.map(({ key }) => key).slice(1), [keys[0], 'after-cancel']);
  assert.equal(rows.orders.length, 2);
  record({ role: 'cancelled', urls, keys: rows.invoices.map(({ key }) => key), met });
}

/** No fault: a purchase made while the other three have theirs armed. */
export async function control(fixtures: Fixtures) {
  const urls = await route(fixtures);
  const met = [await meet('lost', 4)];
  const started = now();
  const order = (await create(fixtures, 'clean')).expectStatus(201).data;
  const ended = now();
  met.push(await meet('clean', 4));
  const rows = await tables(fixtures.sql);
  assert.deepEqual(rows.invoices, [{ id: order.invoiceId, key: 'clean', totalCents: TOTAL }]);
  assert.deepEqual(rows.orders, [
    { id: order.orderId, key: 'clean', totalCents: TOTAL, invoiceId: order.invoiceId },
  ]);
  record({ role: 'control', urls, keys: ['clean'], met, request: { started, ended } });
}
