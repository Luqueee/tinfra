import { lstat, mkdir, realpath } from 'node:fs/promises';
import { checkArtifacts, planArtifacts, writeArtifacts } from '../../artifacts';
import type { ArtifactInputs } from '../../artifacts';
import { relative, resolve, sep } from 'node:path';
import { validateOutputDirectory } from '../config';
import type { PlanAdapter } from '../config';

export type PlannedGenerator = {
  readonly id: string;
  readonly kind: string;
  readonly dependsOn: readonly string[];
  readonly name: string;
  readonly files: readonly string[];
  readonly stale?: readonly string[];
  readonly collisionHint?: string;
  readonly write: () => Promise<readonly string[]>;
};

export type GeneratorSelection = { readonly project?: string; readonly type?: string };

export function sourcePlan(
  name: string,
  kind: string,
  plan: Pick<PlannedGenerator, 'files' | 'stale' | 'write'>,
  dependsOn: readonly string[] = [],
): PlannedGenerator {
  if (!Array.isArray(dependsOn) || dependsOn.some((id) => typeof id !== 'string'))
    throw new Error(`Invalid generation dependencies for source adapter "${kind}"`);
  return { id: `source:${name}`, kind, dependsOn, name, ...plan };
}
export async function prepareArtifacts(
  plan: ArtifactInputs,
  directory: string,
  prefix: string,
  write: boolean,
): Promise<readonly string[]> {
  if (write) {
    const touched = await planArtifacts(plan, directory);
    await writeArtifacts(plan, directory);
    return touched.map((file) => prefix + file).toSorted();
  }
  const names = [...Object.keys(plan.files), 'tinfra-manifest.json'];
  let exists = true;
  try {
    const info = await lstat(directory);
    if (info.isSymbolicLink() || !info.isDirectory() || (await realpath(directory)) !== directory)
      throw new Error('Generated client directory must be a real directory');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') exists = false;
    else throw error;
  }
  const drift = exists ? await checkArtifacts(plan, directory) : names;
  return drift.map((file) => prefix + file).toSorted();
}

export async function preflightArtifacts(
  plan: ArtifactInputs,
  directory: string,
  prefix: string,
  validateOwnership: boolean,
): Promise<readonly string[]> {
  return (
    await planArtifacts(plan, directory, {
      validateOwnership,
    })
  )
    .map((file) => prefix + file)
    .toSorted();
}

export interface BindingPlan {
  /** The declarations of the contract module, if the binding has one. */
  readonly declarations?: string;
  readonly paths: readonly string[];
  readonly stale: readonly string[];
  readonly write: () => Promise<readonly string[]>;
}

interface ArtifactOutputOptions {
  readonly cwd: string;
  readonly name: string;
  readonly signal: AbortSignal;
  readonly validateOwnership?: boolean;
}

export async function ownedDirectory(parent: string, name: string): Promise<string> {
  const directory = resolve(parent, name);
  await mkdir(directory, { recursive: true });
  if ((await realpath(directory)) !== directory)
    throw new Error('Generated client directory cannot be a symbolic link');
  return directory;
}

export function outputPath(cwd: string, root: string | undefined, path: string): string {
  if (root === undefined) return path;
  if (path.split(/[\\/]/).includes('..') || path.startsWith('/'))
    throw new Error(`Output path cannot escape its configured root: ${path}`);
  const target = resolve(root, path);
  const relativeTarget = relative(root, target);
  if (!relativeTarget || relativeTarget === '..' || relativeTarget.startsWith(`..${sep}`))
    throw new Error(`Output path cannot escape its configured root: ${path}`);
  return relative(cwd, target).split(sep).join('/');
}

function collisionHint(left: PlannedGenerator, right: PlannedGenerator): string {
  const hint = left.collisionHint ?? right.collisionHint;
  return hint === undefined ? '' : `. ${hint}`;
}

function recordDestination(
  file: string,
  plan: PlannedGenerator,
  owners: Map<string, PlannedGenerator>,
  descendantOwners: Map<string, PlannedGenerator>,
) {
  const owner = owners.get(file) ?? descendantOwners.get(file);
  if (owner !== undefined)
    throw new Error(
      `Generated output collision at ${file}: ${owner.name} and ${plan.name}${collisionHint(owner, plan)}`,
    );
  let parent = '';
  for (const segment of file.split('/').slice(0, -1)) {
    parent = parent ? `${parent}/${segment}` : segment;
    const parentOwner = owners.get(parent);
    if (parentOwner !== undefined)
      throw new Error(
        `Generated output collision at ${parent}: ${parentOwner.name} and ${plan.name}${collisionHint(parentOwner, plan)}`,
      );
    if (!descendantOwners.has(parent)) descendantOwners.set(parent, plan);
  }
  owners.set(file, plan);
}

export function validateDestinations(plans: readonly PlannedGenerator[]) {
  const owners = new Map<string, PlannedGenerator>();
  const descendantOwners = new Map<string, PlannedGenerator>();
  for (const plan of plans)
    for (const file of plan.files) recordDestination(file, plan, owners, descendantOwners);
}

export function orderGenerators(plans: readonly PlannedGenerator[]): PlannedGenerator[] {
  const byId = new Map<string, PlannedGenerator>();
  for (const plan of plans) {
    if (byId.has(plan.id)) throw new Error(`Duplicate generator identity: ${plan.id}`);
    byId.set(plan.id, plan);
  }
  for (const plan of plans)
    for (const dependency of plan.dependsOn)
      if (!byId.has(dependency))
        throw new Error(`Unknown generator dependency "${dependency}" for "${plan.id}"`);

  const remaining = new Set(plans);
  const completed = new Set<string>();
  const ordered: PlannedGenerator[] = [];
  const compare = (left: PlannedGenerator, right: PlannedGenerator) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  while (remaining.size) {
    const ready = [...remaining]
      .filter((plan) => plan.dependsOn.every((id) => completed.has(id)))
      .toSorted(compare);
    if (!ready.length)
      throw new Error(
        `Generator dependency cycle: ${[...remaining]
          .map(({ id }) => id)
          .toSorted()
          .join(', ')}`,
      );
    for (const plan of ready) {
      remaining.delete(plan);
      completed.add(plan.id);
      ordered.push(plan);
    }
  }
  return ordered;
}
async function plannedArtifacts(
  options: ArtifactOutputOptions,
  inputs: ArtifactInputs,
  directory: string,
  prefix: string,
): Promise<BindingPlan> {
  const { name, signal } = options;
  const paths = await preflightArtifacts(
    inputs,
    directory,
    prefix,
    options.validateOwnership ?? false,
  );
  const stale = await prepareArtifacts(inputs, directory, prefix, false);
  return {
    paths,
    stale,
    write: async () => {
      signal.throwIfAborted();
      await ownedDirectory(resolve(directory, '..'), name);
      return prepareArtifacts(inputs, directory, prefix, true);
    },
  };
}

export async function planArtifactInputsAt(
  options: ArtifactOutputOptions,
  inputs: ArtifactInputs,
  directory: string,
  prefix: string,
): Promise<BindingPlan> {
  return plannedArtifacts(options, inputs, directory, prefix);
}

export async function planArtifactBinding(
  options: ArtifactOutputOptions & { readonly source: unknown; readonly openapi?: string },
  adapter: PlanAdapter,
  directory: string,
  prefix: string,
): Promise<BindingPlan> {
  if (options.openapi !== undefined) throw new Error('OpenAPI output requires an HTTP source');
  const inputs = await adapter.plan(options.source, {
    cwd: options.cwd,
    signal: options.signal,
    name: options.name,
  });
  return planArtifactInputsAt(options, inputs, directory, prefix);
}

export async function planArtifactInputs(
  options: ArtifactOutputOptions & { readonly outputRoot?: string },
  inputs: ArtifactInputs,
): Promise<BindingPlan> {
  const { cwd, name } = options;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`);
  const directory = resolve(options.outputRoot ?? resolve(cwd, '.tinfra'), name);
  await validateOutputDirectory(
    cwd,
    directory,
    'Generated client directory must be a real directory',
  );
  const prefix = `${relative(cwd, directory).split(sep).join('/')}/`;
  return plannedArtifacts(options, inputs, directory, prefix);
}
