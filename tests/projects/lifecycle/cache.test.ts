import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  cpSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { cleanup, configure, fiberRoot, run, setup } from './support';
import type { Context } from './support';

let context: Context;
beforeAll(() => {
  context = setup();
}, 95_000);
afterAll(() => {
  if (context) cleanup(context);
});

it('reuses unchanged Fiber analysis and repairs damaged artifacts', () => {
  const roots = ['first', 'second'].map((name) => {
    const root = join(context.root, `fiber-${name}`);
    cpSync(fiberRoot, root, { recursive: true });
    const analyzer = join(context.root, `${name}-analyzer`);
    const count = `${analyzer}.count`;
    writeFileSync(analyzer, `#!/bin/sh\nprintf x >> '${count}'\nexec '${context.analyzer}' "$@"\n`);
    chmodSync(analyzer, 0o755);
    return { name, root, analyzer, count };
  });
  const first = roots[0];
  const second = roots[1];
  if (!first || !second) throw new Error('Missing Fiber fixtures');
  configure(context, { name: 'cached', fiber: roots });
  const output = (name: string) => join(context.root, '.tinfra', 'contracts', `${name}.mjs`);
  const cache = (name: string) =>
    join(
      context.root,
      '.tinfra',
      name,
      `source-${createHash('sha256').update(name).digest('hex')}.json`,
    );
  const generate = () => {
    const result = run(context, 'generate');
    expect(result.status, result.stdout + result.stderr).toBe(0);
  };
  generate();
  const outputs = ['orders', 'first', 'second'].map(output);
  const timestamps = outputs.map((path) => statSync(path).mtimeMs);
  const expressCacheTime = statSync(cache('orders')).mtimeMs;
  generate();
  expect(roots.map(({ count }) => readFileSync(count, 'utf8'))).toEqual(['x', 'x']);
  expect(outputs.map((path) => statSync(path).mtimeMs)).toEqual(timestamps);
  appendFileSync(join(first.root, 'main.go'), '\n// A non-semantic source change.\n');
  generate();
  expect(roots.map(({ count }) => readFileSync(count, 'utf8'))).toEqual(['xx', 'x']);
  expect(outputs.map((path) => statSync(path).mtimeMs)).toEqual(timestamps);
  expect(statSync(cache('orders')).mtimeMs).toBe(expressCacheTime);
  const added = join(first.root, 'extra.go');
  writeFileSync(added, 'package main\n');
  generate();
  rmSync(added);
  generate();
  expect(roots.map(({ count }) => readFileSync(count, 'utf8'))).toEqual(['xxxx', 'x']);
  expect(statSync(cache('orders')).mtimeMs).toBe(expressCacheTime);
  const intact = readFileSync(output('first'), 'utf8');
  writeFileSync(cache('first'), '{');
  writeFileSync(output('first'), `${intact}\n// Corrupt generated body.\n`);
  generate();
  expect(roots.map(({ count }) => readFileSync(count, 'utf8'))).toEqual(['xxxxx', 'x']);
  expect(readFileSync(output('first'), 'utf8')).toBe(intact);
  expect(statSync(output('second')).mtimeMs).toBe(timestamps[2]);
}, 120_000);
