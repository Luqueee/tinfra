import { expectTypeOf } from 'vitest';
import type { JsonValue } from '../../../src/protocols/contracts/json-schema';
import type { Diagnostic } from '../../../src/runtime/resources';

// It crosses processes as it is.
expectTypeOf<Diagnostic>().toExtend<JsonValue>();

// A worker sends it and a reporter reads it; only a check has a report.
declare const diagnostic: Diagnostic;
export const sent: string = JSON.stringify(diagnostic satisfies JsonValue);
function summary(value: Diagnostic): string {
  if (value.kind !== 'check') return [value.kind, value.code, value.context['stage']].join(' ');
  const { report } = value;
  return report.verdict === 'incomplete' ? report.reason : `${report.violations.length}`;
}
summary(diagnostic);

const projection = {
  version: 1,
  context: {},
  causes: [],
  cleanup: [],
  truncated: false,
  omitted: [],
} as const;
export const outside: Diagnostic = { ...projection, kind: 'unknown', name: 'PostgresError' };

export const rejected: readonly Diagnostic[] = [
  // @ts-expect-error -- no message of an outside error
  { ...projection, kind: 'unknown', message: 'password is hunter2' },
  // @ts-expect-error -- nor of Tinfra
  { ...projection, kind: 'tinfra', code: 'resource_failed', message: 'db failed' },
  // @ts-expect-error -- no live cause
  { ...projection, kind: 'tinfra', code: 'resource_failed', cause: new Error('x') },
  // @ts-expect-error -- a check that passed throws nothing
  { ...projection, kind: 'check', code: 'x', report: { verdict: 'passed' } },
];
