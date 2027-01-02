import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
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

// A team keeps its last member. The racy application counts the members before it works, the
// corrected one after.
const team = (/** @type {boolean} */ racy) => {
  const leave =
    (/** @type {string} */ name) =>
    async (/** @type {{ data: Set<string> }} */ { data }) => {
      const alone = data.size === 1;
      await sleep(25);
      if (racy ? alone : data.size === 1) return new Response(null, { status: 409 });
      data.delete(name);
      return new Response(null, { status: 204 });
    };
  return check.concurrency({
    given: () => new Set(['ana', 'leo']),
    run: { ana: leave('ana'), leo: leave('leo') },
    read: ({ data }) => data.size,
    attempts: 3,
  });
};
const said = /neither order leaves \(attempt [1-3] of 3\)/;

const runner = process.env.TEAM_RUNNER;
if (runner) {
  /** @type {unknown} */
  const loaded = await import(runner);
  assert.ok(typeof loaded === 'object' && loaded !== null && 'test' in loaded);
  assert.ok(typeof loaded.test === 'function');
  Reflect.apply(loaded.test, undefined, ['the last member stays', () => team(true)]);
} else {
  await assert.rejects(team(true), (error) => CheckError.is(error) && said.test(error.message));
  assert.equal((await team(false)).verdict, 'passed');

  // This file, run again as a test of each runner, must fail there and show the message.
  // Once is enough: the runners are started the same way from Node and from Bun.
  if (!process.versions.bun) {
    const file = 'consumer-network.test.mjs';
    copyFileSync(fileURLToPath(import.meta.url), file);
    for (const [from, ...command] of [
      ['node:test', process.execPath, '--test'],
      ['bun:test', 'bun', 'test'],
      ['vitest', process.execPath, 'node_modules/vitest/vitest.mjs', 'run'],
    ]) {
      const [program, ...args] = command;
      const result = spawnSync(program, [...args, `./${file}`], {
        encoding: 'utf8',
        env: { ...process.env, TEAM_RUNNER: from },
      });
      const output = stripVTControlCharacters(`${result.stdout}${result.stderr}`);
      assert.equal(result.status, 1, `${from}: ${result.error ?? output}`);
      assert.match(output, said, from);
    }
  }
}
