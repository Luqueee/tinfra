import { resolve } from 'node:path';

export interface PublicEntry {
  /** The specifier a consumer imports: `tinfra`, `tinfra/vitest`, `@tinfra/kit`. */
  readonly name: string;
  /** Workspace folder, relative to the repository root. */
  readonly workspace: string;
  /** The `exports` key: `.` or `./vitest`. */
  readonly subpath: string;
  /** Absolute path of the built declarations. */
  readonly types: string;
  /** Absolute path of the built ESM module. */
  readonly esm: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readObject(file: string): Promise<Record<string, unknown>> {
  const value: unknown = await Bun.file(file).json();
  if (!isObject(value)) throw new Error(`Expected an object in ${file}`);
  return value;
}

export async function workspacePaths(root: string): Promise<string[]> {
  const value = (await readObject(resolve(root, 'package.json'))).workspaces;
  if (!Array.isArray(value) || !value.every((item: unknown) => typeof item === 'string'))
    throw new Error('Expected a list of workspace paths');
  return value;
}

function publicEntry(
  root: string,
  workspace: string,
  name: string,
  [subpath, conditions]: [string, unknown],
): PublicEntry {
  if (
    !(subpath === '.' || /^\.\/[a-zA-Z0-9/_-]+$/.test(subpath)) ||
    !isObject(conditions) ||
    typeof conditions.types !== 'string' ||
    typeof conditions.import !== 'string'
  )
    throw new Error(`Unsupported public entry ${name}:${subpath}`);
  return {
    name: `${name}${subpath.slice(1)}`,
    workspace,
    subpath,
    types: resolve(root, workspace, conditions.types),
    esm: resolve(root, workspace, conditions.import),
  };
}

async function packageEntries(root: string, workspace: string): Promise<PublicEntry[]> {
  if (workspace.includes('*')) throw new Error(`Unsupported workspace pattern: ${workspace}`);
  const manifest = await readObject(resolve(root, workspace, 'package.json'));
  const { name } = manifest;
  if (typeof name !== 'string' || !isObject(manifest.exports))
    throw new Error(`Missing public exports in ${workspace}`);
  if (Object.keys(manifest.exports).length === 0) {
    if (
      name === '@tinfra/cli' &&
      isObject(manifest.bin) &&
      typeof manifest.bin['tinfra-cli'] === 'string'
    )
      return [];
    throw new Error(`No public exports in ${workspace}`);
  }
  return Object.entries(manifest.exports)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map((entry) => publicEntry(root, workspace, name, entry));
}

/** Every entry of every published workspace, as the manifests declare them. */
export async function publicEntries(root: string): Promise<PublicEntry[]> {
  const paths = await workspacePaths(root);
  return (await Promise.all(paths.map((workspace) => packageEntries(root, workspace)))).flat();
}
