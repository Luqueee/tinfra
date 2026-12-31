import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, relative, resolve, sep } from 'node:path';
import type {
  GeneratorCapability,
  GeneratorContext,
  GeneratorPlan,
  Importer,
} from '../../../runtime/resources';
import { renderInfra } from '../../../artifacts/compose';
import { readTopology } from '../../../sources/compose/source';
import type { ComposeInput, SourceOptions } from '../../../sources/compose/source';
import { composeStack } from '../../../infrastructure/engines/compose/stack';
import type { Topology } from '../../../sources/compose/topology';

/** Named string outputs for each service. */
export type Services = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** A statically analyzed Compose stack.
 * @typeParam S - The services and their declared output names.
 */
export interface ComposeImporter<S extends Services = Services> extends Importer<S> {
  readonly kind: 'tinfra.compose';
  readonly topology: Topology;
  readonly generator: GeneratorCapability;
}

/** Options for loading Compose sources and naming their generated infra type. */
export interface ComposeOptions extends SourceOptions {
  /** Required when multiple input files or a basename/output collision makes the name ambiguous. */
  readonly name?: string;
}

function outputName(inputs: readonly ComposeInput[], options: ComposeOptions): string | undefined {
  if (options.name !== undefined) return options.name;
  const [input] = inputs;
  return inputs.length === 1 && typeof input === 'string'
    ? basename(input, extname(input))
    : undefined;
}

function sourceIdentity(inputs: readonly ComposeInput[], cwd: string): string {
  return inputs
    .map((input, index) =>
      typeof input === 'string' ? resolve(cwd, input) : `inline-${index + 1}`,
    )
    .join('|');
}

function outputLocation(
  name: string | undefined,
  context: GeneratorContext,
): { file: string; output: string } {
  if (name === undefined)
    throw new Error(
      'Compose generation needs one input file with an unambiguous basename or an explicit name in compose(..., { name }).',
    );
  if (name === '' || name === '.' || name === '..' || name.includes('/') || name.includes('\\'))
    throw new Error(`Invalid Compose output name "${name}"`);
  const file = resolve(context.outputRoot, name, 'infra.ts');
  const output = relative(context.cwd, file).split(sep).join('/');
  if (output === '..' || output.startsWith('../') || output.startsWith('/'))
    throw new Error(`Compose output escapes the project root: ${output}`);
  return { file, output };
}

async function readCurrent(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function planInfra(
  context: GeneratorContext,
  name: string | undefined,
  text: string,
  explicitName: string | undefined,
): Promise<GeneratorPlan> {
  context.signal.throwIfAborted();
  const { file, output } = outputLocation(name, context);
  const current = await readCurrent(file);
  const outputs = [output];
  return {
    outputs,
    stale: current === text ? [] : outputs,
    ...(explicitName === undefined
      ? {
          collisionHint: `Set an explicit name in compose(..., { name }) to choose a distinct output directory.`,
        }
      : {}),
    write: async () => {
      context.signal.throwIfAborted();
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
      return outputs;
    },
  };
}

function infraGenerator(
  identity: string,
  name: string | undefined,
  text: string,
  explicitName: string | undefined,
): GeneratorCapability {
  return {
    id: `compose:${identity}:${explicitName ?? ''}`,
    kind: 'tinfra.compose',
    ...(name === undefined ? {} : { name }),
    dependsOn: [],
    plan: (context) => planInfra(context, name, text, explicitName),
  };
}
/** Reads Compose sources and describes their services without starting them.
 * @typeParam S - The generated service output types.
 * @param files - Compose file paths or inline fragments, in merge order.
 * @param options - Working directory and interpolation variables.
 * @returns A Compose importer containing the topology and service resources.
 * @throws ComposeError when a source is invalid or unsupported.
 * @remarks Published host ports are always randomly assigned, even when the source pins one.
 * @example
 * ```ts
 * export default tinfra.include(compose<Infra>('./compose.yaml')).bind('api', ({ db }) => service({ ... }));
 * ```
 */
export function compose<S extends Services = Services>(
  files: ComposeInput | readonly ComposeInput[],
  options?: ComposeOptions,
): ComposeImporter<S>;
export function compose(
  files: ComposeInput | readonly ComposeInput[],
  options: ComposeOptions = {},
): ComposeImporter {
  const inputs = Array.isArray(files) ? files : [files];
  const cwd = resolve(options.cwd ?? process.cwd());
  const topology = readTopology(inputs, { ...options, cwd });
  const name = outputName(inputs, options);
  const identity = sourceIdentity(inputs, cwd);
  const text = renderInfra(topology);
  return {
    kind: 'tinfra.compose',
    topology,
    resources: composeStack(topology),
    generator: infraGenerator(identity, name, text, options.name),
  };
}
