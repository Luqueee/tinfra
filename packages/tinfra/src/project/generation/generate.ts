import type { WebBindingMetadata } from '../../runtime/environment';
import { assertDistinctAutomaticWeb, isPathlessWeb, observeConfiguredWeb } from '../observation';
import { orderGenerators, sourcePlan, validateDestinations } from './artifact-output';
import type { PlannedGenerator } from './artifact-output';
import { planAutomaticWeb, planBinding, planResourceGenerators } from './prepare';
import { context } from './adapters';
import { planProjectView, viewName } from './view';
import type { ProjectContext } from './adapters';
import type { CheckedProject, CommandOptions, GeneratedProject } from '../config/options';

function assertSelectedType(options: CommandOptions, plans: readonly PlannedGenerator[]) {
  if (options.type !== undefined && plans.length === 0)
    throw new Error(`No generators found for type "${options.type}".`);
}

type Project = ProjectContext;
type WebSource = {
  readonly source: { readonly kind: string; readonly path?: string };
  readonly openapi?: string;
};

function automaticWebOptions(project: Project, options: CommandOptions) {
  return {
    cwd: project.cwd,
    signal: project.signal,
    tinfra: project.tinfra,
    ...(project.output === undefined ? {} : { outputRoot: project.output }),
    type: options.type,
    project: options.project,
    hasConfiguredWeb: Object.values(project.tinfra.sources()).some(
      ({ source }) => source.kind === 'web',
    ),
  };
}

function webRequest(
  project: Project,
  options: CommandOptions,
  bindingName?: string,
  check = false,
) {
  return {
    ...automaticWebOptions(project, options),
    ...(bindingName === undefined ? {} : { bindingName }),
    ...(check ? { check: true } : {}),
    ...(bindingName !== undefined && !check && options.generate === true
      ? {
          observe: (name: string, metadata: WebBindingMetadata) =>
            observeConfiguredWeb(
              project.tinfra,
              { name, metadata },
              project.signal,
              (notice) => options.onWebConsent?.(name, metadata, notice) ?? Promise.resolve(false),
            ),
        }
      : {}),
  };
}

function sources(project: Project, options: CommandOptions) {
  return Object.entries(project.tinfra.sources())
    .filter(([name, binding]) => {
      if (options.project !== undefined && options.project !== name) return false;
      if (options.type !== undefined && options.type !== binding.source.kind) return false;
      // A restricted run checks no contract outside `only`; web evidence is the run's own.
      return binding.source.kind === 'web' || (options.only?.includes(name) ?? true);
    })
    .toSorted(([left], [right]) => left.localeCompare(right));
}

type WriteContext = {
  readonly project: Project;
  readonly plans: readonly PlannedGenerator[];
  readonly generated: GeneratedProject[];
};

async function planSources(project: Project, options: CommandOptions): Promise<PlannedGenerator[]> {
  const plans: PlannedGenerator[] = [];
  const selected = sources(project, options);
  await assertDistinctAutomaticWeb(project.tinfra, selected);
  for (const [name, binding] of selected) {
    project.signal.throwIfAborted();
    if (isPathlessWeb(binding)) {
      const discovered = await planAutomaticWeb(webRequest(project, options, name));
      if (discovered) plans.push(sourcePlan(name, 'web', discovered));
      continue;
    }
    const plan = await planBinding({
      cwd: project.cwd,
      name,
      ...binding,
      registry: project.registry,
      signal: project.signal,
      ...(project.output === undefined ? {} : { outputRoot: project.output }),
      validateOwnership: true,
    });
    const dependencies = project.registry.get(binding.source.kind)?.dependsOn ?? [];
    plans.push(
      sourcePlan(
        name,
        binding.source.kind,
        {
          files: plan.paths,
          stale: plan.stale,
          write: plan.write,
        },
        dependencies,
      ),
    );
  }
  const discovered = await planAutomaticWeb(webRequest(project, options));
  if (discovered)
    plans.push(
      sourcePlan(discovered.name, 'web', discovered, project.registry.get('web')?.dependsOn ?? []),
    );
  plans.push(...(await planResourceGenerators(project, options)));
  assertSelectedType(options, plans);
  return orderGenerators(plans);
}

async function writePlan(execution: WriteContext, index: number, plan: PlannedGenerator) {
  const { project, plans, generated } = execution;
  let writing = false;
  try {
    project.signal.throwIfAborted();
    writing = true;
    generated.push({ project: plan.name, files: await plan.write() });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const completed = generated.flatMap(({ files }) => files);
    const cancelledBeforeWrite = project.signal.aborted && !writing;
    const remaining = plans
      .slice(cancelledBeforeWrite ? index : index + 1)
      .flatMap(({ files }) => files);
    throw new Error(
      `${cancelledBeforeWrite ? 'Generation cancelled' : `Generation failed for ${plan.name}: ${message}`}. Completed outputs: ${completed.join(', ') || 'none'}.${cancelledBeforeWrite ? '' : ` The failed generator may have partially changed: ${plan.files.join(', ') || 'none'}.`} Not attempted: ${remaining.join(', ') || 'none'}.`,
      { cause },
    );
  }
}

async function writePlans(
  project: Project,
  plans: readonly PlannedGenerator[],
): Promise<readonly GeneratedProject[]> {
  const generated: GeneratedProject[] = [];
  const execution = { project, plans, generated };
  for (const [index, plan] of plans.entries()) await writePlan(execution, index, plan);
  return generated;
}

/** Plans every selected source before writing any generated artifact. */
export async function generateSources(
  project: Project,
  options: CommandOptions = {},
): Promise<readonly GeneratedProject[]> {
  const plans = await planSources(project, options);
  validateDestinations(plans);
  const view = await planProjectView(project);
  await view?.preflight();
  const generated = await writePlans(project, plans);
  return view ? [...generated, { project: viewName, files: await view.write() }] : generated;
}

/** Discovers source-backed bindings and writes their generated contracts. */
export async function generateProjects(
  options: CommandOptions = {},
): Promise<readonly GeneratedProject[]> {
  return generateSources(await context(options), options);
}

type CheckExecution = {
  readonly project: Project;
  readonly options: CommandOptions;
  readonly plans: PlannedGenerator[];
  readonly checked: CheckedProject[];
  /** The declarations of the checked contracts, for the project view. */
  readonly declarations: Map<string, string>;
};
async function checkPathlessWebSource(execution: CheckExecution, name: string) {
  const { project, options, plans, checked } = execution;
  const discovered = await planAutomaticWeb(webRequest(project, options, name, true));
  if (!discovered) return;
  plans.push(sourcePlan(name, 'web', discovered, project.registry.get('web')?.dependsOn ?? []));
  checked.push({
    project: name,
    stale: discovered.stale ?? [],
    ...(discovered.unknown ? { unknown: discovered.unknown } : {}),
  });
}

async function checkSelectedSource(
  execution: CheckExecution,
  name: string,
  binding: WebSource,
): Promise<void> {
  const { project, plans, checked } = execution;
  project.signal.throwIfAborted();
  if (isPathlessWeb(binding)) {
    await checkPathlessWebSource(execution, name);
    return;
  }
  const plan = await planBinding({
    cwd: project.cwd,
    name,
    ...binding,
    registry: project.registry,
    signal: project.signal,
    ...(project.output === undefined ? {} : { outputRoot: project.output }),
  });
  const dependencies = project.registry.get(binding.source.kind)?.dependsOn ?? [];
  if (plan.declarations !== undefined) execution.declarations.set(name, plan.declarations);
  plans.push(
    sourcePlan(
      name,
      binding.source.kind,
      {
        files: plan.paths,
        stale: plan.stale,
        write: plan.write,
      },
      dependencies,
    ),
  );
  checked.push({ project: name, stale: plan.stale });
}

/** Compares generated files with fresh generation without writing anything. */
export async function checkSources(
  project: Project,
  options: CommandOptions = {},
  includeAutomaticWeb = true,
): Promise<readonly CheckedProject[]> {
  const checked: CheckedProject[] = [];
  const selected = sources(project, options);
  const plans: PlannedGenerator[] = [];
  const declarations = new Map<string, string>();
  const execution = { project, options, plans, checked, declarations };
  for (const [name, binding] of selected) await checkSelectedSource(execution, name, binding);
  const discovered = includeAutomaticWeb
    ? await planAutomaticWeb(webRequest(project, options))
    : undefined;
  if (discovered) {
    plans.push(
      sourcePlan(discovered.name, 'web', discovered, project.registry.get('web')?.dependsOn ?? []),
    );
    checked.push({ project: discovered.name, stale: discovered.stale ?? [] });
  }
  const resources = await planResourceGenerators(project, options);
  plans.push(...resources);
  assertSelectedType(options, plans);
  checked.push(...resources.map(({ name, stale = [] }) => ({ project: name, stale })));
  const ordered = orderGenerators(plans);
  validateDestinations(ordered);
  const view = await planProjectView(project, declarations);
  if (view) checked.push({ project: viewName, stale: await view.stale() });
  return checked.toSorted((left, right) => left.project.localeCompare(right.project));
}

/** Compares generated files with fresh generation without writing anything. */
export async function checkProjects(
  options: CommandOptions = {},
): Promise<readonly CheckedProject[]> {
  return checkSources(await context(options), options, true);
}
