import { describe, expect, it } from 'vitest';
// The built package is a second copy of the same classes, as another installation would be.
import { TinfraError as InstalledTinfraError } from 'tinfra';
import * as installed from 'tinfra/protocols';
import { TinfraError } from '../../../src';
import {
  GrpcStatusError,
  HttpResponseParseError as ExportedParseError,
  HttpStatusError,
} from '../../../src/protocols';
import { statusOf } from '../../../src/protocols/clients/rpc/server/status';
import { catalog, classes } from './catalog';

const hostile = () => {
  throw new Error('hostile');
};

const declareNotFound = () => class NotFound extends HttpStatusError {};

describe('is', () => {
  it.each(catalog)('%o recognizes its own errors only', (errorClass, code, make) => {
    const error = make();
    expect(error.code).toBe(code);
    expect(TinfraError.is(error)).toBe(true);
    const recognizing = classes.filter((other) => other.is(error));
    expect(recognizing).toEqual([TinfraError, errorClass]);
  });

  it('does not confuse two subclasses of the caller that share a name', () => {
    const [First, Second] = [declareNotFound(), declareNotFound()];
    const error = new First(new Response(null, { status: 404 }));
    expect([First.is(error), Second.is(error)]).toEqual([true, false]);
    class HttpResponseParseError extends TinfraError {}
    const namesake = new HttpResponseParseError('mine', 'no');
    expect(ExportedParseError.is(namesake)).toBe(false);
    expect(HttpResponseParseError.is(new ExportedParseError(new Response(), 'bad'))).toBe(false);
  });

  it('recognizes a subclass of the caller as its ancestors', () => {
    class NotFound extends HttpStatusError {}
    const error = new NotFound(new Response(null, { status: 404 }));
    expect([TinfraError.is(error), HttpStatusError.is(error), NotFound.is(error)]).toEqual([
      true,
      true,
      true,
    ]);
    expect(NotFound.is(new HttpStatusError(new Response()))).toBe(false);
  });

  it('works across two installed copies, without instanceof', () => {
    const theirs = new installed.HttpStatusError(new Response(null, { status: 500 }));
    expect(theirs).not.toBeInstanceOf(TinfraError);
    expect([TinfraError.is(theirs), HttpStatusError.is(theirs)]).toEqual([true, true]);
    expect(GrpcStatusError.is(theirs)).toBe(false);
    const ours = new HttpStatusError(new Response());
    expect([InstalledTinfraError.is(ours), installed.HttpStatusError.is(ours)]).toEqual([
      true,
      true,
    ]);
  });

  const revoked = Proxy.revocable({}, {});
  revoked.revoke();

  it('runs no getter of the thrown value', () => {
    let reads = 0;
    const prototype = Object.defineProperty({}, Symbol.for('tinfra.error'), { get: () => ++reads });
    expect(TinfraError.is(Object.create(prototype))).toBe(false);
    expect(reads).toBe(0);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'http_status'],
    ['a plain Error', new Error('no')],
    ['an object with a code', { code: 'http_status', name: 'HttpStatusError' }],
    ['a proxy that throws', new Proxy({}, { get: hostile, getPrototypeOf: hostile })],
    ['a revoked proxy', revoked.proxy],
    [
      'a getter that throws',
      Object.defineProperty({}, Symbol.for('tinfra.error'), { get: hostile }),
    ],
    ['its own copy of the tag', { [Symbol.for('tinfra.error')]: 'tinfra/TinfraError' }],
    [
      'a tag behind a getter',
      Object.create(Object.defineProperty({}, Symbol.for('tinfra.error'), { get: hostile })),
    ],
  ])('is false for %s', (_, value) => {
    expect(classes.filter((errorClass) => errorClass.is(value))).toEqual([]);
  });
});

it('keeps the status of a handler error made by another copy', () => {
  const error = new installed.GrpcStatusError(5, 'no such bot');
  expect(error.status).toEqual({ code: 5, message: 'no such bot' });
  expect(statusOf(error)).toEqual({ code: 5, details: 'no such bot' });
  expect(statusOf(new Error('boom'))).toEqual({ code: 13, details: 'boom' });
});
