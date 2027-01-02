// The built package stands for a second installed copy.
import { TinfraError as Installed } from 'tinfra';
import { expect, it } from 'vitest';
import { codeOf } from '../../../src/project/test-run/exit';
import { TinfraError } from '../../../src/runtime/errors';
import { ResourceError } from '../../../src/runtime/execution/errors';
import { CheckError } from '../../../src/protocols/checks/errors';

const text = (value: unknown) => JSON.stringify(TinfraError.diagnose(value));

it('keeps secrets of messages, properties and causes out of the projection', () => {
  const foreign = Object.assign(new Error('Bearer abcdefgh.ijk'), {
    url: 'postgres://app:hunter2@db/x',
    code: 'ECONNREFUSED',
  });
  const error = new TinfraError('resource_failed', 'hunter2', { cause: foreign });
  expect(text(error)).not.toMatch(/hunter2|abcdefgh|postgres/);
  expect(TinfraError.diagnose(error)).toMatchObject({
    version: 1,
    kind: 'tinfra',
    code: 'resource_failed',
    omitted: ['message', 'stack'],
    causes: [{ kind: 'unknown', name: 'Error', code: 'ECONNREFUSED' }],
  });
});

it('runs no code of a hostile value and never throws', () => {
  let ran = 0;
  const trap = () => {
    ran += 1;
    throw new Error('hunter2');
  };
  const getters = Object.defineProperties(
    {},
    { code: { get: trap }, cause: { get: trap }, toJSON: { get: trap } },
  );
  const empty: unknown = Object.create(null);
  const values = [
    getters,
    { toString: trap, toJSON: trap },
    new Proxy(new Error('hunter2'), { get: trap, getPrototypeOf: trap, ownKeys: trap }),
    empty,
    'hunter2',
    null,
  ];
  for (const value of values) {
    expect(TinfraError.diagnose(value).kind).toBe('unknown');
    expect(text(value)).not.toContain('hunter2');
  }
  expect(ran).toBe(0);
});

it('stays bounded for circular chains and large aggregates', () => {
  const a = new TinfraError('resource_failed', 'a');
  a.cause = new TinfraError('resource_failed', 'b', { cause: a });
  expect(TinfraError.diagnose(a).causes[0]?.causes).toEqual([]);
  const many = Array.from({ length: 100 }, () => new Error('x'));
  expect(TinfraError.diagnose(new AggregateError(many))).toMatchObject({ truncated: true });
  expect(text(new AggregateError(many)).length).toBeLessThan(2000);
});

it('lists a failed release apart from the assertion that stays first', () => {
  const release = new ResourceError('db', 'release', new Error('hunter2'));
  const first = new Error('assertion');
  const both = new AggregateError([first, release], 'Execution and cleanup failed', {
    cause: first,
  });
  const found = TinfraError.diagnose(both);
  expect(found.cleanup).toMatchObject([{ code: 'resource_failed', context: { id: 'db' } }]);
  expect(found.causes).toHaveLength(1);
  expect(codeOf(found)).toBe(3);
});

it('projects a check with its finding, and recognizes another installed copy', () => {
  expect(Installed).not.toBe(TinfraError);
  expect(TinfraError.diagnose(new Installed('missing_binary', 'x'))).toMatchObject({
    kind: 'tinfra',
    code: 'missing_binary',
  });
  const evidence = { scenarios: [], injections: 0, excused: [], elapsedMs: 0 };
  const check = new CheckError(
    { ...evidence, verdict: 'incomplete', reason: 'https://a:hunter2@host' },
    'hunter2',
    { cleanup: [], traces: [] },
  );
  const found = Installed.diagnose(check);
  expect(found).toMatchObject({
    kind: 'check',
    code: 'check_incomplete',
    report: { verdict: 'incomplete', reason: 'https://***@host' },
  });
  expect(codeOf(found)).toBe(1);
});
