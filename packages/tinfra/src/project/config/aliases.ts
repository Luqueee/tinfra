import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { TinfraError } from '../../runtime/environment';

/** A name that a file of the project maps to a path. */
export interface Alias {
  readonly name: string;
  /** Absolute, or relative to the folder of `file`; may end in a wildcard. */
  readonly target: string;
  readonly file: string;
}

/** Fails on an alias that points into the output folder that this run does not use. */
export type AliasCheck = (aliases: readonly Alias[]) => void;

function inside(root: string, path: string): boolean {
  const from = relative(root, path);
  return !isAbsolute(from) && from !== '..' && !from.startsWith(`..${sep}`);
}

function refuse(aliases: readonly Alias[], configured: string, effective: string): void {
  for (const { name, target, file } of aliases) {
    const path = resolve(dirname(file), target.replace(/[*$].*/, ''));
    if (inside(configured, path) && !inside(effective, path))
      throw new TinfraError(
        'invalid_options',
        `The alias "${name}" of ${file} points into ${configured}, but this run uses ${effective}. Point it at ${effective}, or run without an output override.`,
      );
  }
}

/** The relative paths among the values of `imports`, under any condition. */
function paths(value: unknown): string[] {
  if (typeof value === 'string') return value.startsWith('./') ? [value] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(paths);
}

async function packageImports(file: string): Promise<Alias[]> {
  let imports: unknown;
  try {
    const manifest: unknown = JSON.parse(await readFile(file, 'utf8'));
    imports = Object(manifest).imports;
  } catch {
    // A run that does not need the manifest must not fail because of it.
    return [];
  }
  if (typeof imports !== 'object' || imports === null) return [];
  return Object.entries(imports).flatMap(([name, value]) =>
    paths(value).map((target) => ({ name, target, file })),
  );
}

async function tsconfigPaths(file: string): Promise<Alias[]> {
  const { default: ts } = await import('typescript');
  const read = new Set([file]);
  const text = (path: string) => ts.sys.readFile(path);
  const host = {
    ...ts.sys,
    // Only the options are wanted, not the files the configuration includes.
    readDirectory: () => [],
    readFile: (path: string) => (read.add(path), text(path)),
  };
  const config: unknown = ts.readConfigFile(file, text).config ?? {};
  const { options } = ts.parseJsonConfigFileContent(config, host, dirname(file), undefined, file);
  if (!options.paths) return [];
  const pathsBase = options['pathsBasePath'];
  const own = typeof pathsBase === 'string' ? pathsBase : dirname(file);
  const base = options.baseUrl ?? own;
  // The configuration that declares `paths`, which may be one that `file` extends.
  const declares = (path: string) =>
    dirname(path) === own && Boolean(ts.readConfigFile(path, text).config?.compilerOptions?.paths);
  const declared = [...read].find(declares) ?? file;
  return Object.entries(options.paths).flatMap(([name, targets]) =>
    targets.map((target) => ({ name, target: resolve(base, target), file: declared })),
  );
}

/**
 * Checks the `imports` of the nearest `package.json` and the `paths` of the nearest `tsconfig.json`,
 * and answers the check for the aliases only the runner knows. With no override it reads nothing.
 */
export async function checkAliases(
  cwd: string,
  configured: string,
  effective: string,
): Promise<AliasCheck | undefined> {
  if (configured === effective) return undefined;
  const check: AliasCheck = (aliases) => refuse(aliases, configured, effective);
  const { default: ts } = await import('typescript');
  const exists = (path: string) => ts.sys.fileExists(path);
  const nearest = (name: string) => ts.findConfigFile(cwd, exists, name);
  const manifest = nearest('package.json');
  const tsconfig = nearest('tsconfig.json');
  if (manifest) check(await packageImports(manifest));
  if (tsconfig) check(await tsconfigPaths(tsconfig));
  return check;
}
