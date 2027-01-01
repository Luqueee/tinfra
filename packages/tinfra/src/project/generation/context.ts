import { realpath } from 'node:fs/promises';
import { fiberSourceAdapter, ginSourceAdapter } from '../../sources';
import { expressSourceAdapter, fastifySourceAdapter } from '../../sources';
import type { Bindings, Tinfra } from '../../runtime/environment';
import { projects, resolveOutputRoot } from '../config';
import type { AdapterRegistry, LoadOptions } from '../config';
import type { CommandOptions } from '../config/options';
import { webAdapter } from '../observation';
import { descriptorAdapter, openApiSourceAdapter, typespecSourceAdapter } from './adapters';

export interface ProjectContext {
  readonly cwd: string;
  readonly registry: AdapterRegistry;
  readonly tinfra: Tinfra<Bindings>;
  readonly output: string | undefined;
  readonly signal: AbortSignal;
}
export async function context(
  options: CommandOptions,
  load: LoadOptions = {},
): Promise<ProjectContext> {
  options.signal?.throwIfAborted();
  const cwd = await realpath(options.cwd ?? process.cwd());
  const {
    registry,
    tinfra,
    output: configuredOutput,
  } = await projects(
    cwd,
    options.project,
    [
      expressSourceAdapter,
      fastifySourceAdapter,
      fiberSourceAdapter,
      ginSourceAdapter,
      openApiSourceAdapter,
      typespecSourceAdapter,
      descriptorAdapter,
      webAdapter,
    ],
    load,
  );
  const configured = options.output ?? configuredOutput;
  const output = configured === undefined ? undefined : await resolveOutputRoot(cwd, configured);
  return { cwd, registry, tinfra, output, signal: options.signal ?? new AbortController().signal };
}
