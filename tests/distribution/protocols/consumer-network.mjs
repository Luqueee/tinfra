import assert from 'node:assert/strict';
import { open } from 'tinfra';
import { check, CheckError } from 'tinfra/checks';
import { http } from 'tinfra/protocols';
import { network } from 'tinfra/resources';

// The bank charges once per key; the application only sends one when it is correct.
const charges = [];
const keys = new Set();
/** @param {Request} request */
const bank = async (request) => {
  const id = await request.text();
  const key = request.headers.get('idempotency-key');
  if (key === null || !keys.has(key)) charges.push(id);
  keys.add(key);
  return Response.json({}, { status: 201 });
};

const net = await open(network({ services: { bank } }));
// The application answers 502 when it gets nothing from the bank.
/**
 * @param {string} id
 * @param {Record<string, string>} headers
 */
const buy = (id, headers = {}) =>
  fetch(`${net.url.bank}/charges`, { method: 'POST', body: id, headers }).catch(
    () => new Response(null, { status: 502 }),
  );
const scenario = {
  faults: http.faults(net, { when: (request, { id }) => request.body === id }),
  retryOnce: (attempt) => attempt.result.status >= 500,
  read: ({ id }) => charges.filter((charge) => charge === id).length,
  verify: ({ state }) => assert.ok(state <= 1, `charged ${state} times`),
};

const passed = await check.resilience({
  ...scenario,
  run: ({ id }) => buy(id, { 'idempotency-key': id }),
});
assert.equal(passed.verdict, 'passed');
assert.equal(passed.injections, 3);

await assert.rejects(check.resilience({ ...scenario, run: ({ id }) => buy(id) }), (error) => {
  assert.ok(error instanceof CheckError && CheckError.is(error));
  assert.equal(error.report.verdict, 'failed');
  assert.match(error.message, /charged 2 times/);
  return true;
});
await net.close();
await assert.rejects(fetch(net.url.bank));
