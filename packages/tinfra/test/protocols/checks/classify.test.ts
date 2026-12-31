import { describe, expect, it } from 'vitest';
import { brief, isTransportError, outcomeOf } from '../../../src/protocols/checks';
import { answer, noResponse } from './fakes';

const read = (value: unknown, threw = false) => {
  const outcome = outcomeOf(value, threw);
  if (outcome.kind !== 'crashed') return outcome.kind;
  return outcome.failedDependency ? 'failed dependency' : 'crashed';
};

describe.concurrent('outcomeOf', () => {
  it.each([
    [200, 'accepted'],
    [303, 'refused'],
    [409, 'refused'],
    [500, 'crashed'],
    [501, 'crashed'],
    [502, 'failed dependency'],
    [504, 'failed dependency'],
    [505, 'crashed'],
  ])('reads a %i the same when it is returned, held or thrown', (status, kind) => {
    const response = answer(status);
    expect(read(response)).toBe(kind);
    expect(read({ response })).toBe(kind);
    const thrown = kind === 'accepted' ? 'unclassified' : kind;
    expect(read(response, true)).toBe(thrown);
    expect(read(Object.assign(new Error('status'), { response }), true)).toBe(thrown);
  });

  it('invents nothing from a value that only looks like an answer', () => {
    const foreign = { response: { status: 409, ok: false } };
    expect(read(foreign)).toBe('accepted');
    expect(read(foreign, true)).toBe('unclassified');
    expect(read(new TypeError('x is not a function'), true)).toBe('unclassified');
    expect(read(undefined, true)).toBe('unclassified');
  });

  it('believes the mark of the adapter over the status that arrived before the failure', () => {
    const late = Object.assign(new Error('the body never ended'), {
      response: answer(200),
      '~outcome': { kind: 'unclassified', label: 'incomplete body' },
    });
    expect(outcomeOf(late, true)).toEqual({ kind: 'unclassified', label: 'incomplete body' });
    expect(isTransportError(late)).toBe(false);
  });

  it.each([
    { kind: 'transport', code: 'reset', label: 'x' },
    { kind: 'crashed', label: 'x' },
    { kind: 'refused' },
    { kind: 'fine', label: 'x' },
  ])('ignores a mark that says nothing readable: %o', (mark) => {
    expect(read({ '~outcome': mark, response: answer(409) })).toBe('refused');
  });

  it('takes a thrown value as a transport error only with its code and cause', () => {
    const real = noResponse('dns');
    expect(isTransportError(real)).toBe(true);
    expect(isTransportError({ '~outcome': real['~outcome'], code: 'dns', cause: 1 })).toBe(false);
    expect(isTransportError(Object.assign(new Error('x'), { '~outcome': real['~outcome'] }))).toBe(
      false,
    );
  });
});

const trap = () => {
  throw new Error('a trap of the thrown value');
};

describe.concurrent('the phase of a transport error', () => {
  it('may be absent', () => {
    const { code, '~outcome': outcome } = noResponse('dns');
    const silent = Object.assign(new Error('x'), { cause: 1, code, '~outcome': outcome });
    expect(isTransportError(silent)).toBe(true);
  });

  it.each(['sent', undefined, 3])('may not be %s', (phase) => {
    expect(isTransportError(Object.assign(noResponse('dns'), { phase }))).toBe(false);
  });

  it('that cannot be read leaves the error as it was thrown', () => {
    const error = Object.defineProperty(noResponse('dns'), 'phase', { get: trap });
    expect(isTransportError(error)).toBe(false);
    expect(outcomeOf(error, true)).toMatchObject({ kind: 'transport', code: 'dns' });
    expect(brief(error)).toBe('no response (dns)');
  });
});

describe.concurrent('a value that cannot be read', () => {
  const hostile = new Proxy({}, { get: trap, has: trap, getPrototypeOf: trap });
  const getter = Object.defineProperty(new Error('x'), '~outcome', { get: trap });

  it.each([hostile, getter, Object.create(null)])('never replaces what was thrown', (value) => {
    expect(outcomeOf(value, true).kind).toBe('unclassified');
    expect(isTransportError(value)).toBe(false);
    expect(brief(value)).toBeTypeOf('string');
  });

  it('reads the code of a mark once, so a getter cannot change its answer', () => {
    const codes = ['dns'];
    const mark = {
      kind: 'transport',
      label: 'x',
      get code() {
        return codes.pop();
      },
    };
    expect(outcomeOf({ '~outcome': mark }, true)).toMatchObject({ code: 'dns' });
  });

  it('believes no kind that only converts to one', () => {
    const mark = { kind: { toString: () => 'refused' }, label: 'x' };
    expect(outcomeOf({ '~outcome': mark }, true).kind).toBe('unclassified');
  });
});
