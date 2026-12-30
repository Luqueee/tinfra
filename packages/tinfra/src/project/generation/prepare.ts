import { createHash } from 'node:crypto';
import { relative, resolve, sep } from 'node:path';
import type { PortableHttpContract } from '../../protocols/contracts/http';
import { generateServiceContract } from '../../artifacts';
import type { SourceAdapter, SourceContext } from '../../sources/core';
import { sourceKey, readCached, readOwned, writeCached, writeChanged } from './cache';
import { openApiDocument, prepareOpenApi, writeOpenApi } from './openapi';
import {
  isGeneratorCapability,
  isGeneratorPlan,
  isPlanAdapter,
  safeProjectOutputs,
  validateOutputDirectory,
} from '../config';
import type { AdapterRegistry } from '../config';
import {
  outputPath,
  ownedDirectory,
  planArtifactBinding,
  planArtifactInputs,
} from './artifact-output';
import type { BindingPlan, GeneratorSelection, PlannedGenerator } from './artifact-output';
import type { Bindings, Tinfra } from '../../runtime/environment';
import {
  assertSafeAutomaticWebWrite,
  automaticWebInputs,
  checkObservedArtifacts,
  resolveWebModelForRequest,
  shouldCheckObservedWeb,
  shouldSkipWeb,
  validateWebModel,
} from '../observation';
import type { AutomaticWebRequest, ResolvedWebModel } from '../observation';

type ResourceGenerator = Tinfra<Bindings>['generators'] extends () => readonly (infer Generator)[]
  ? Generator
  : never;

interface PreparedService {
  readonly adapter: SourceAdapter<PortableHttpContract>;
  readonly cache: string;
  readonly contract: PortableHttpContract;
  readonly cacheWriteKey: string | undefined;
  readonly source: unknown;
}

interface BindingOptions {
  readonly cwd: string;
  readonly name: string;
  readonly source: { readonly kind: string };
  readonly openapi?: string;
  readonly registry: AdapterRegistry;
  readonly signal: AbortSignal;
  readonly outputRoot?: string;
}

interface PlanBindingOptions extends BindingOptions {
  readonly validateOwnership?: boolean;
}

type ResourceGeneratorProject = {
  readonly cwd: string;
  readonly output: string | undefined;
  readonly signal: AbortSignal;
  readonly tinfra: Pick<Tinfra<Bindings>, 'generators'>;
};

async function planResourceGenerator(
  project: ResourceGeneratorProject,
  outputRoot: string,
  capability: ResourceGenerator,
): Promise<PlannedGenerator> {
  if (!isGeneratorCapability(capability))
    throw new Error('Invalid generator capability contributed by a resource or importer');
  const plan = await capability.plan({
    cwd: project.cwd,
    outputRoot,
    signal: project.signal,
  });
  if (!isGeneratorPlan(plan)) throw new Error(`Invalid generation plan from ${capability.id}`);
  const files = await safeProjectOutputs(project.cwd, plan.outputs);
  const stale = await safeProjectOutputs(project.cwd, plan.stale);
  if (stale.some((file) => !files.includes(file)))
    throw new Error(`Generator ${capability.id} reported a stale path it does not produce`);
  return {
    id: capability.id,
    kind: capability.kind,
    dependsOn: capability.dependsOn,
    name: capability.name ?? capability.id,
    files,
    stale,
    ...(plan.collisionHint === undefined ? {} : { collisionHint: plan.collisionHint }),
    write: () => plan.write(),
  };
}

export async function planResourceGenerators(
  project: ResourceGeneratorProject,
  options: GeneratorSelection,
): Promise<PlannedGenerator[]> {
  const outputRoot = project.output ?? resolve(project.cwd, '.tinfra');
  const planned: PlannedGenerator[] = [];
  for (const capability of project.tinfra.generators()) {
    if (
      (options.project !== undefined &&
        options.project !== capability.id &&
        options.project !== capability.name) ||
      (options.type !== undefined && options.type !== capability.kind)
    )
      continue;
    planned.push(await planResourceGenerator(project, outputRoot, capability));
  }
  return planned;
}
async function prepareService(options: {
  readonly context: SourceContext;
  readonly name: string;
  readonly source: { readonly kind: string };
  readonly adapter: SourceAdapter<PortableHttpContract>;
}): Promise<PreparedService> {
  const { context, name, source, adapter } = options;
  const cache = resolve(
    context.cwd,
    '.tinfra',
    name,
    `source-${createHash('sha256').update(name).digest('hex')}.json`,
  );
  const key = await sourceKey(adapter, source, context);
  const cached = key ? await readCached(cache, key) : undefined;
  const contract = cached ?? (await adapter.discover(source, context)).contract;
  if (!contract.operations.length) throw new Error('Service has no selected operations');
  return {
    adapter,
    cache,
    cacheWriteKey: cached === undefined ? key : undefined,
    contract,
    source,
  };
}

async function writeServiceCache(context: SourceContext, service: PreparedService): Promise<void> {
  const { cacheWriteKey } = service;
  if (
    cacheWriteKey === undefined ||
    cacheWriteKey !== (await sourceKey(service.adapter, service.source, context))
  )
    return;
  await writeCached(service.cache, cacheWriteKey, service.contract);
}

async function planHttpBinding(
  options: PlanBindingOptions,
  adapter: SourceAdapter<PortableHttpContract>,
  directory: string,
  prefix: string,
): Promise<BindingPlan> {
  const { cwd, name, source, signal, openapi, outputRoot } = options;
  const context = { cwd, signal };
  let service: PreparedService;
  try {
    service = await prepareService({ context, name, source, adapter });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Cannot generate ${name}: ${message}`, { cause });
  }
  const content = await generateServiceContract(name, service.contract);
  const file = resolve(directory, 'contract.ts');
  const output = openapi === undefined ? undefined : outputPath(cwd, outputRoot, openapi);
  const document =
    output === undefined ? undefined : openApiDocument(output, name, service.contract);
  const paths = [
    `${prefix}contract.ts`,
    ...(document === undefined ? [] : [document.output]),
  ].toSorted();
  const staleOpenApi = await prepareOpenApi(cwd, document);
  const header = content.slice(0, content.indexOf('\n') + 1);
  // A write rejects a handwritten contract before any output; a check only lists it as stale.
  const current = await readOwned(file, options.validateOwnership ? header : undefined);
  const staleContract = current === content ? [] : [`${prefix}contract.ts`];
  return {
    paths,
    stale: [...staleContract, ...staleOpenApi].toSorted(),
    write: async () => {
      signal.throwIfAborted();
      await readOwned(file, header);
      await ownedDirectory(resolve(cwd, '.tinfra'), name);
      await writeServiceCache(context, service);
      if (document !== undefined) await writeOpenApi(cwd, document);
      await ownedDirectory(resolve(directory, '..'), name);
      await readOwned(file, header);
      await writeChanged(file, content);
      return paths;
    },
  };
}

/** Resolves and validates one generator while retaining its inputs for execution. */
export async function planBinding(options: PlanBindingOptions): Promise<BindingPlan> {
  const { cwd, name, source, registry } = options;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`);
  const directory = resolve(options.outputRoot ?? resolve(cwd, '.tinfra'), name);
  await validateOutputDirectory(
    cwd,
    directory,
    'Generated client directory must be a real directory',
  );
  const prefix = `${relative(cwd, directory).split(sep).join('/')}/`;
  const adapter = registry.get(source.kind);
  if (!adapter)
    throw new Error(
      `Unknown source adapter kind: ${source.kind}; known kinds: ${[...registry.keys()].join(', ')}`,
    );
  return isPlanAdapter(adapter)
    ? planArtifactBinding(options, adapter, directory, prefix)
    : planHttpBinding(options, adapter, directory, prefix);
}

/** Generates or compares the contract of one source-backed binding. */
export async function prepareBinding(
  options: BindingOptions & { readonly write: boolean },
): Promise<readonly string[]> {
  const { write, ...binding } = options;
  const plan = await planBinding({
    ...binding,
    ...(write ? { validateOwnership: true } : {}),
  });
  return write ? plan.write() : plan.stale;
}
async function planAutomaticWebArtifacts(options: AutomaticWebRequest, model: ResolvedWebModel) {
  const mayBeUnknown = validateWebModel(options, model);
  if (mayBeUnknown === undefined) return undefined;
  const name = options.bindingName ?? 'web-discovery';
  const plan = await planArtifactInputs(
    {
      cwd: options.cwd,
      name,
      signal: options.signal,
      validateOwnership: true,
      ...(options.outputRoot === undefined ? {} : { outputRoot: options.outputRoot }),
    },
    automaticWebInputs(options, model),
  );
  const check = shouldCheckObservedWeb(options, mayBeUnknown)
    ? await checkObservedArtifacts(options.cwd, plan.paths, model, readOwned)
    : undefined;
  assertSafeAutomaticWebWrite(options, check, plan.paths);
  return {
    name,
    files: plan.paths,
    stale: check?.unknown ? check.stale : plan.stale,
    ...(check?.unknown ? { unknown: plan.paths } : {}),
    write: plan.write,
  };
}

/** Plans one detected static or consented live web model through the artifact ownership path. */
export async function planAutomaticWeb(options: AutomaticWebRequest) {
  if (shouldSkipWeb(options)) return undefined;
  return planAutomaticWebArtifacts(options, await resolveWebModelForRequest(options));
}
