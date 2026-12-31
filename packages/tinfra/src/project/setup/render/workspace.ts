import { Effect } from 'effect';
import { ProjectError } from '../errors';
import { appendToChain, insertTop } from './existing';
import { identifier, quote } from './source';
import { changed, current, replace } from './write';
import type { WriteOptions, WriteResult } from './write';

/** A project of a workspace: the prefix of its bindings and its directory under the workspace root. */
export interface WorkspaceProject {
  /** Lowercase letters, digits and hyphens, starting with a letter; `billing` gives `billing-api`. */
  readonly name: string;
  /** Where the project's `tinfra.config.ts` is, relative to the workspace root. */
  readonly dir: string;
}

function refuse(message: string, hint: string): ProjectError {
  return new ProjectError('invalid_workspace', message, hint);
}

function check(projects: readonly WorkspaceProject[]): void {
  if (projects.length === 0)
    throw refuse(
      'A workspace needs at least one project',
      'Pass the projects that have a configuration',
    );
  const seen = new Map<string, string>();
  for (const { name, dir } of projects) {
    if (!/^[a-z][a-z0-9-]*$/.test(name))
      throw refuse(
        `Project name "${name}" is not valid`,
        'Use lowercase letters, digits and hyphens, starting with a letter',
      );
    if (dir.startsWith('/') || dir.split('/').includes('..'))
      throw refuse(
        `${name}: "${dir}" leaves the workspace`,
        'Give the directory relative to the workspace root, without ".."',
      );
    const clash = seen.get(identifier(name));
    if (clash !== undefined)
      throw refuse(
        `Projects "${clash}" and "${name}" would have the same import name`,
        'Rename one of them',
      );
    seen.set(identifier(name), name);
  }
}

const importOf = ({ name, dir }: WorkspaceProject) =>
  `import ${identifier(name)} from ${quote(`./${dir.replace(/^\.\/|\/$/g, '')}/tinfra.config`)};`;
const includeOf = ({ name }: WorkspaceProject) => `  .include(${quote(name)}, ${identifier(name)})`;

function fresh(projects: readonly WorkspaceProject[]): string {
  return [
    "import { tinfra } from 'tinfra';",
    ...projects.map(importOf),
    '',
    `export default tinfra\n${projects.map(includeOf).join('\n')};`,
    '',
  ].join('\n');
}

/**
 * Writes the workspace configuration that includes each project's configuration under its name,
 * so two projects can each have an `api`. Like {@link write}, an existing file is never
 * regenerated: the projects it does not include yet are added to its chain, or, when its shape is
 * not one that can be extended, it is left alone and the lines to add are returned.
 *
 * @param projects - The projects, each with a prefix and a directory.
 * @param file - The workspace configuration path; directories are relative to it.
 * @param options - `read`: the content the caller last saw, to refuse over a newer edit.
 * @throws {ProjectError} `invalid_workspace` or `file_changed`.
 */
export async function workspace(
  projects: readonly WorkspaceProject[],
  file: string,
  options: WriteOptions = {},
): Promise<WriteResult> {
  check(projects);
  const before = await current(file);
  if (options.read !== undefined && (before ?? '') !== options.read) throw changed(file);
  const names = projects.map((project) => project.name);
  if (before === undefined) {
    await Effect.runPromise(replace(file, fresh(projects), undefined));
    return { status: 'created', file, added: names, skipped: [] };
  }
  const known = new Set(
    [...before.matchAll(/\.include\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1] ?? ''),
  );
  const missing = projects.filter((project) => !known.has(project.name));
  const skipped = names.filter((name) => known.has(name));
  const added = missing.map((project) => project.name);
  if (missing.length === 0) return { status: 'unchanged', file, added, skipped };
  const chain = appendToChain(before, missing.map(includeOf));
  const lines = missing.map(importOf).filter((line) => !before.includes(line));
  if (chain === undefined)
    return {
      status: 'printed',
      file,
      added,
      skipped,
      text: [...lines, ...missing.map(includeOf)].join('\n'),
    };
  await Effect.runPromise(replace(file, insertTop(chain, lines), before));
  return { status: 'updated', file, added, skipped };
}
