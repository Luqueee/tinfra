import type { StartPlan } from 'tinfra/codegen';
import { ProjectError } from 'tinfra/project';
import type { ServiceSpec } from 'tinfra/project';
import { checkedCwd } from './setup';

/** Result of comparing manifest data, not a loaded or executed configuration file. */
export interface StartPlanComparison {
  readonly differences: readonly string[];
  readonly unverifiable: readonly string[];
}

function compareEnvironment(
  start: StartPlan,
  spec: ServiceSpec,
  differences: string[],
  unverifiable: string[],
) {
  const { listen } = spec;
  // What `listen.env` adds to the environment counts as much as what `env` says.
  const env =
    listen?.env === undefined ? spec.env : { ...spec.env, [listen.env]: String(listen.port) };
  for (const key of new Set([...Object.keys(start.env), ...Object.keys(env ?? {})])) {
    const actual = env?.[key];
    if (actual !== undefined && typeof actual !== 'string') unverifiable.push(`env.${key}`);
    else if (start.env[key] !== actual) differences.push(`env.${key}`);
  }
}

function compareFields(start: StartPlan, spec: ServiceSpec, differences: string[]) {
  if (JSON.stringify(start.command) !== JSON.stringify(spec.command)) differences.push('command');
  if (start.port.value !== spec.listen?.port) differences.push('port');
  if (!sameReadiness(start, spec.ready)) differences.push('readiness');
}

/** A plan has one check that accepts any 2xx: a group or a required status is another one. */
function sameReadiness({ readiness }: StartPlan, ready: ServiceSpec['ready']): boolean {
  if (!('type' in ready) || readiness.type !== ready.type) return false;
  return (
    ready.type !== 'http' || (ready.status === undefined && (readiness.path ?? '/') === ready.path)
  );
}

/**
 * Compares a plan with supplied service data without loading or executing `tinfra.config.ts`.
 * References, secrets and unavailable working directories are reported as unverifiable.
 * Pass `signal` to cancel.
 */
export async function compareStartPlan(
  start: StartPlan,
  spec: ServiceSpec,
  projectRoot: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<StartPlanComparison> {
  const differences: string[] = [];
  const unverifiable = ['tinfra.config.ts'];
  try {
    const expected = await checkedCwd(start.cwd, projectRoot, options.signal);
    const actual = await checkedCwd(spec.cwd ?? '.', projectRoot, options.signal);
    if (expected !== actual) differences.push('cwd');
  } catch (error) {
    if (!(error instanceof ProjectError)) throw error;
    if (error.code === 'cwd_unavailable') unverifiable.push('cwd');
    else differences.push('cwd');
  }
  compareFields(start, spec, differences);
  compareEnvironment(start, spec, differences, unverifiable);
  return { differences, unverifiable };
}
