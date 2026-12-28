import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { atOnce, TinfraError } from 'tinfra';

// A team keeps its last member. The racy application counts the members before it works, the
// corrected one after.
/** @returns {import('tinfra').AtOnceScenario<Set<string>>} */
const team = (/** @type {boolean} */ racy) => {
  /** @returns {(id: string, members: Set<string>) => Promise<Response>} */
  const leave = (/** @type {string} */ name) => async (_id, members) => {
    const alone = members.size === 1;
    await sleep(5);
    if (racy ? alone : members.size === 1) return new Response(null, { status: 409 });
    members.delete(name);
    return new Response(null, { status: 204 });
  };
  return {
    given: () => new Set(['ana', 'leo']),
    run: { 'ana leaves': leave('ana'), 'leo leaves': leave('leo') },
    read: (_id, members) => [...members],
  };
};
const said = /Sent at once, `ana leaves` and `leo leaves` leave a result that neither order leaves/;

const runner = process.env.AT_ONCE_RUNNER;
if (runner) {
  /** @type {unknown} */
  const loaded = await import(runner);
  assert.ok(typeof loaded === 'object' && loaded !== null && 'test' in loaded);
  assert.ok(typeof loaded.test === 'function');
  Reflect.apply(loaded.test, undefined, ['the last member stays', () => atOnce(team(true))]);
} else {
  await assert.rejects(atOnce(team(true)), (error) => {
    assert.ok(error instanceof TinfraError);
    assert.equal(error.code, 'neither_order');
    assert.match(error.message, said);
    return true;
  });
  await atOnce(team(false));

  // This file, run again as a test of each runner, must fail there and show the message.
  // Once is enough: the runners are started the same way from Node and from Bun.
  if (!process.versions.bun) {
    const file = 'consumer-at-once.test.mjs';
    copyFileSync(fileURLToPath(import.meta.url), file);
    for (const [from, ...command] of [
      ['node:test', process.execPath, '--test'],
      ['bun:test', 'bun', 'test'],
      ['vitest', process.execPath, 'node_modules/vitest/vitest.mjs', 'run'],
    ]) {
      const [program, ...args] = command;
      const result = spawnSync(program, [...args, `./${file}`], {
        encoding: 'utf8',
        env: { ...process.env, AT_ONCE_RUNNER: from },
      });
      const output = stripVTControlCharacters(`${result.stdout}${result.stderr}`);
      assert.equal(result.status, 1, `${from}: ${result.error ?? output}`);
      assert.match(output, said, from);
    }
  }
}
