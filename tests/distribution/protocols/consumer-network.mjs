import assert from 'node:assert/strict';
import { Fragile, open, TinfraError } from 'tinfra';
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
const buy = (id, headers = {}) =>
  fetch(`${net.url.bank}/charges`, { method: 'POST', body: `${id}`, headers });
const check = (id) => assert.equal(charges.filter((charge) => charge === id).length, 1);

const report = await net.survives({
  run: (id) => buy(id, { 'idempotency-key': id }),
  check,
  patience: 100,
});
assert.deepEqual(
  report.tries.map(({ fault, result }) => [fault, result]),
  [
    ['twice at once', 'passed'],
    ['unreachable', 'passed'],
    ['reply lost', 'passed'],
    ['error 503', 'passed'],
  ],
);

await assert.rejects(net.survives({ run: (id) => buy(id), check, patience: 100 }), (error) => {
  assert.ok(error instanceof Fragile && error instanceof TinfraError);
  assert.deepEqual(
    error.report.broken.map(({ fault }) => fault),
    ['twice at once', 'reply lost'],
  );
  assert.match(error.message, /bank did POST \/charges, but its reply was lost/);
  return true;
});

await assert.rejects(
  net.survives({
    example: { total: 4200 },
    changes: 3,
    seed: 1,
    run: (id, { total }) => (total === 0 ? undefined : buy(id, { 'idempotency-key': id })),
    check,
    patience: 100,
  }),
  (error) => {
    assert.ok(error instanceof Fragile);
    assert.equal(error.report.seed, 1);
    assert.deepEqual(
      error.report.broken.map(({ variant }) => variant),
      ['total: 0'],
    );
    return true;
  },
);
await net.close();
await assert.rejects(fetch(net.url.bank));
