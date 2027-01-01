import { resolve } from 'node:path';
import type { Component } from '../../infrastructure/components';
import { boundComponents } from '../config';
import type { ProjectComponentsOptions } from '../config';
import { context } from '../generation';
import type { CommandOptions, MissingBinary } from '../config/options';

export async function projectComponents(
  options: ProjectComponentsOptions,
): Promise<readonly Component[]> {
  const { bindings, ...load } = options;
  const { cwd, tinfra, signal } = await context(load);
  signal.throwIfAborted();
  return boundComponents(tinfra, bindings, cwd);
}

/**
 * Reads the schema of a database binding of a `tinfra` project and writes `<output>/<name>/schema.ts`
 * (`tinfra introspect <name>`); with `check` it only compares.
 */
export async function introspectProject(
  options: CommandOptions & { readonly name: string; readonly check: boolean },
): Promise<string> {
  // The generated schema is what this writes, so the configuration is loaded without reading it.
  const { cwd, output, tinfra, signal } = await context(options, { emptySchemas: true });
  const { path, stale, changes } = await tinfra.introspect(options.name, {
    dir: output ?? resolve(cwd, '.tinfra'),
    check: options.check,
    cwd,
    signal,
  });
  if (stale) {
    const list = changes.map((change) => `\n  ${change}`).join('');
    throw new Error(`${path} is out of date. Run tinfra introspect ${options.name}.${list}`);
  }
  return path;
}

/**
 * Removes the containers that runs that ended without cleaning up left behind (`tinfra clean`), and
 * the temporary state of their component services.
 *
 * @returns The ids of the containers it removed.
 */
export async function cleanProjects(options: CommandOptions = {}): Promise<readonly string[]> {
  const { tinfra, signal } = await context(options);
  const removed = await tinfra.clean({ signal });
  return removed;
}

/**
 * Looks for the executables that the services declare with `requires` (`tinfra doctor`) without
 * starting anything; `only` limits it to those bindings and what they need.
 *
 * @returns The ones that are missing.
 */
export async function doctorProjects(
  options: CommandOptions = {},
): Promise<readonly MissingBinary[]> {
  const { tinfra } = await context(options);
  return tinfra.missingBinaries(options.only);
}
