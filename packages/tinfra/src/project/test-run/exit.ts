// The exit code that `tinfra test` owes to a failure: the CLI reads it off the thrown value.
import { types } from 'node:util';
import { TinfraError } from '../../runtime/environment';

export type ExitCode = 1 | 2 | 3;

const mark = Symbol.for('tinfra.exitCode');

const infrastructure = new Set([
  'resource_failed',
  'missing_resource',
  'network_busy',
  'unreachable_address',
  'migration_failed',
]);

const configuration = new Set([
  'unknown_binding',
  'name_taken',
  'scope_violation',
  'invalid_binding',
  'dependency_cycle',
  'missing_binary',
  'capability_registered',
  'missing_schema',
  'missing_output',
  'isolation_unsupported',
  'invalid_network',
  'invalid_compose',
  'invalid_contract',
  'invalid_descriptor',
]);

/** What a projection says on its own; only its kind and codes are read. */
interface Projected {
  readonly kind: 'tinfra' | 'check' | 'unknown';
  readonly code?: string;
  readonly causes: readonly Projected[];
  readonly cleanup: readonly Projected[];
}

function ownCode({ kind, code = '' }: Projected): number {
  if (kind === 'check' || code === 'expectation_failed') return 1;
  if (kind !== 'tinfra') return 0;
  if (infrastructure.has(code)) return 3;
  return configuration.has(code) ? 2 : 0;
}

/** The highest code that a projection and what hangs below it ask for; 0 when none does. */
export function codeOf(found: Projected): number {
  return Math.max(ownCode(found), ...[...found.causes, ...found.cleanup].map(codeOf));
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !types.isProxy(value);

function marked(value: unknown, depth = 0): number {
  if (!isObject(value) || depth > 3) return 0;
  const own: unknown = Object.getOwnPropertyDescriptor(value, mark)?.value;
  const errors: unknown = Object.getOwnPropertyDescriptor(value, 'errors')?.value;
  const listed = Array.isArray(errors) ? errors.map((item) => marked(item, depth + 1)) : [];
  return Math.max(typeof own === 'number' ? own : 0, ...listed);
}

/** Records on `error` the code it asks for; `reports` are what the workers told about the run. */
export function classified(
  error: unknown,
  fallback: ExitCode,
  reports: readonly Projected[] = [],
): unknown {
  const found = Math.max(marked(error), codeOf(TinfraError.diagnose(error))) || fallback;
  const value = Math.max(found, ...reports.map(codeOf));
  if (isObject(error)) Reflect.defineProperty(error, mark, { value, configurable: true });
  return error;
}
