import { TinfraError } from 'tinfra';
import { expect, it } from 'vitest';
import { describeError } from '../../src/report';

const ours = (message: string, cause?: unknown) =>
  new TinfraError('resource_failed', message, { cause });

const trap = () => {
  throw new Error('read');
};

const chain = (...messages: string[]) =>
  messages
    .slice(0, -1)
    .reduceRight((cause, message) => ours(message, cause), ours(messages.at(-1) ?? ''));

it('prints the message alone when there is no cause', () => {
  expect(describeError(ours('boom'))).toBe('boom');
});

it('prints one caused by line per link of the chain', () => {
  expect(describeError(chain('Resource apiDb failed', 'not ready', 'refused'))).toBe(
    'Resource apiDb failed\n  caused by: not ready\n  caused by: refused',
  );
});

it('skips a cause that repeats the previous line and an empty one', () => {
  expect(describeError(chain('a', 'a', '', 'b', 'b'))).toBe('a\n  caused by: b');
});

it('stops the chain at five links and does not loop on a circular one', () => {
  const lines = describeError(chain('0', '1', '2', '3', '4', '5', '6', '7')).split('\n');
  expect(lines).toEqual(['0', ...['1', '2', '3', '4', '5'].map((m) => `  caused by: ${m}`)]);
  const a = ours('a');
  a.cause = ours('b', a);
  expect(describeError(a)).toBe('a\n  caused by: b');
});

it('lists the members of an AggregateError, capped and indented below the chain', () => {
  const members = Array.from({ length: 7 }, (_, i) => ours(`m${i}`));
  const error = ours('top', new AggregateError(members, 'Execution and cleanup failed'));
  expect(describeError(error).split('\n')).toEqual([
    'top',
    expect.stringMatching(/^ {2}caused by: AggregateError at \S+:\d+:\d+$/) as unknown,
    ...[0, 1, 2, 3, 4].map((i) => `    caused by: m${i}`),
  ]);
});

it('shows only the name and a plain code of an error that Tinfra did not create', () => {
  const secret = Object.assign(new Error('password=hunter2'), {
    code: 'ECONNREFUSED',
    detail: 'hunter2',
  });
  const odd = Object.assign(new RangeError('hunter2'), { code: 'hunter2 and more' });
  for (const verbose of [false, true]) {
    expect(describeError(ours('down', secret), verbose)).toMatch(
      /  caused by: Error \(ECONNREFUSED\) at \S+causes\.test\.ts:\d+:\d+/,
    );
    expect(describeError(new Error('hunter2', { cause: odd }), verbose)).toMatch(
      /^Error at \S+\n  caused by: RangeError at \S+causes\.test\.ts:\d+:\d+$/,
    );
    expect(describeError(ours('down', secret), verbose)).not.toContain('hunter2');
  }
});

it('says the type of a cause that is not an Error, and reads nothing of it', () => {
  const hostile = {
    toString: () => {
      throw new Error('read');
    },
  };
  const empty: unknown = Object.create(null);
  for (const cause of ['hunter2', hostile, empty])
    expect(describeError(ours('down', cause))).toBe(
      `down\n  caused by: a value of type ${typeof cause}`,
    );
  const proxy = new Proxy(new Error('hunter2'), { get: trap, getPrototypeOf: trap });
  expect(describeError(ours('down', proxy))).toBe('down\n  caused by: a value of type object');
});

it('masks URL credentials and bearer tokens, and adds only the frames of Tinfra with --verbose', () => {
  const error = ours(
    'no postgres://app:hunter2@db/x with Bearer abcdefgh.ijk',
    new Error('hunter2'),
  );
  expect(describeError(error)).toMatch(
    /^no postgres:\/\/\*\*\*@db\/x with Bearer \*\*\*\n  caused by: Error at \S+causes\.test\.ts:\d+:\d+$/,
  );
  const verbose = describeError(error, true);
  expect(verbose).toMatch(/\n {4}at /);
  expect(verbose.split('caused by: Error')[1]).not.toContain('\n');
});
