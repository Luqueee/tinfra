import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { isRegularFile, listDirectory, realPath } from './registry/files';
import type { Diagnostic, Registry } from './registry/model';

const skipped = new Set([
  '.git',
  '.worktree',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.turbo',
]);
const sourceExtensions = new Set(['.ts', '.tsx', '.mts', '.cts']);
const astroDeclarations = ['website/.astro/types.d.ts', 'website/.astro/content.d.ts'];
// What `generate:example:*` writes next to an example; Git ignores it.
const exampleView =
  /^examples\/[^/]+\/\.tinfra\/(?:project\.d\.mts|api\/[^/]+\.d\.ts|contracts\/[^/]+\.d\.mts)$/;
export const rootTestCategories = ['generation', 'projects', 'http', 'distribution'];
function isTestFile(file: string): boolean {
  return (
    /(?:\.test|\.spec)(?:-d)?\.[cm]?tsx?$/.test(file) ||
    file
      .split(path.sep)
      .some((part) => ['test', 'tests', 'typetest', 'fixture', 'fixtures'].includes(part))
  );
}
// Examples are whole projects a reader runs: they keep their own tests and are not production code.
function isExample(file: string): boolean {
  return file.startsWith('examples/') && !file.split('/').some((part) => part.startsWith('.'));
}
function isApprovedTestLocation(file: string, registry: Registry): boolean {
  const typeTest = /\.test-d\.[cm]?tsx?$/.test(file);
  const roots = [
    ...registry.packages.map((item) => item.path),
    ...(registry.toolingRoots ?? []).map((source) => path.posix.dirname(source)),
  ];
  if (roots.some((base) => file.startsWith(`${base}/typetest/`))) return true;
  if (typeTest) return false;
  return (
    (file.startsWith('tests/') && rootTestCategories.includes(file.split('/')[1] ?? '')) ||
    roots.some((base) => file.startsWith(`${base}/test/`))
  );
}
// Exception to Bun-only I/O: Bun.file cannot open with O_NOFOLLOW, which rejects a symlink swapped in after the checks.
async function readRegular(root: string, file: string): Promise<Uint8Array> {
  const absolute = path.resolve(root, file);
  if (
    !absolute.startsWith(`${root}${path.sep}`) ||
    (await realPath(absolute)) !== absolute ||
    !(await isRegularFile(absolute))
  )
    throw new Error('Unsafe artifact path');
  const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function sha256(bytes: Uint8Array | string): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}
function webManifest(value: unknown): value is {
  files: Record<string, unknown>;
  sources: unknown[];
} {
  if (
    !object(value) ||
    Object.keys(value).toSorted().join(',') !== 'dependencies,files,generator,sources,version' ||
    value.version !== 1 ||
    value.generator !== 'tinfra-web-model-3' ||
    !object(value.dependencies) ||
    Object.keys(value.dependencies).length !== 0
  )
    return false;
  if (!object(value.files) || !Array.isArray(value.sources) || value.sources.length !== 1)
    return false;
  return ['web.json,web.ts', 'discovery.json,web.json,web.ts'].includes(
    Object.keys(value.files).toSorted().join(','),
  );
}
function portableSourceId(id: string): boolean {
  return (
    id !== '' &&
    !id.includes('\\') &&
    !/^[A-Za-z]:/.test(id) &&
    id.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}
function sourceRecord(source: unknown): source is { id: string; sha256: string } {
  return (
    object(source) &&
    Object.keys(source).toSorted().join(',') === 'id,sha256' &&
    typeof source.id === 'string' &&
    typeof source.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(source.sha256)
  );
}
async function validAutomaticSource(
  root: string,
  directory: string,
  expected: string,
): Promise<boolean> {
  const discovery: unknown = JSON.parse(
    new TextDecoder().decode(await readRegular(root, `${directory}/discovery.json`)),
  );
  return (
    object(discovery) &&
    'contract' in discovery &&
    sha256(JSON.stringify(discovery.contract)) === expected
  );
}
async function validSource(
  root: string,
  project: string,
  directory: string,
  manifest: { files: Record<string, unknown>; sources: unknown[] },
): Promise<boolean> {
  const source = manifest.sources[0];
  if (!sourceRecord(source)) return false;
  if (source.id === 'tinfra:automatic-web-discovery')
    return (
      'discovery.json' in manifest.files &&
      (await validAutomaticSource(root, directory, source.sha256))
    );
  if ('discovery.json' in manifest.files || !portableSourceId(source.id)) return false;
  return sha256(await readRegular(root, path.join(project, source.id))) === source.sha256;
}
function webArtifactPath(parts: string[], marker: number): boolean {
  return (
    marker >= 0 &&
    !parts.slice(0, marker).some((part) => part.startsWith('.')) &&
    parts.length === marker + 3 &&
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(parts[marker + 1] ?? '') &&
    ['web.ts'].includes(parts[marker + 2] ?? '')
  );
}
// Manifest ownership and hashes detect drift, not forgery by a local author.
async function ownedWebArtifacts(root: string, file: string): Promise<boolean> {
  const parts = file.split('/');
  const marker = parts.indexOf('.tinfra');
  if (!webArtifactPath(parts, marker)) return false;
  const project = parts.slice(0, marker).join('/');
  const directory = parts.slice(0, marker + 2).join('/');
  try {
    const manifest: unknown = JSON.parse(
      new TextDecoder().decode(await readRegular(root, `${directory}/tinfra-manifest.json`)),
    );
    if (!webManifest(manifest) || !(await validSource(root, project, directory, manifest)))
      return false;
    for (const [name, hash] of Object.entries(manifest.files)) {
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) return false;
      if (sha256(await readRegular(root, `${directory}/${name}`)) !== hash) return false;
    }
    return true;
  } catch {
    return false;
  }
}
async function scan(
  directory: string,
  root: string,
  result: string[],
  links: string[],
): Promise<void> {
  for (const entry of await listDirectory(directory)) {
    if (skipped.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isSymbolicLink) {
      links.push(path.relative(root, absolute).split(path.sep).join('/'));
      continue;
    }
    if (entry.isDirectory) {
      await scan(absolute, root, result, links);
      continue;
    }
    if (entry.isFile && sourceExtensions.has(path.extname(entry.name))) {
      const file = path.relative(root, absolute).split(path.sep).join('/');
      if (!astroDeclarations.includes(file) && !exampleView.test(file)) result.push(file);
    }
  }
}
async function unownedFiles(root: string, files: string[]): Promise<string[]> {
  const owned = await Promise.all(files.map((file) => ownedWebArtifacts(path.resolve(root), file)));
  return files.filter((_, index) => !owned[index]);
}
export async function repositorySources(root: string): Promise<string[]> {
  const files: string[] = [];
  await scan(root, root, files, []);
  return (await unownedFiles(root, files)).map((file) => path.join(root, file));
}
function isAuthorizedSource(file: string, authorized: ReadonlySet<string>): boolean {
  return file.startsWith('website/src/') || authorized.has(file);
}
export async function separationDiagnostics(
  root: string,
  authorizedSources: string[],
  registry: Registry,
): Promise<Diagnostic[]> {
  const files: string[] = [];
  const links: string[] = [];
  await scan(root, root, files, links);
  const diagnostics: Diagnostic[] = links.map((file) => ({
    ruleId: 'STRUCT-004',
    path: file,
    message: 'Repository source paths must not be hidden behind symlinks.',
  }));
  const authorized = new Set(
    authorizedSources.map((file) => path.relative(root, file).split(path.sep).join('/')),
  );
  for (const file of await unownedFiles(root, files)) {
    if (isExample(file)) continue;
    const test = isTestFile(file);
    if (file.split('/').some((part) => part.startsWith('.')))
      diagnostics.push({
        ruleId: 'STRUCT-007',
        path: file,
        message: 'TypeScript source must not be stored in hidden paths.',
      });
    if (test && !isApprovedTestLocation(file, registry))
      diagnostics.push({
        ruleId: 'STRUCT-005',
        path: file,
        message:
          'Tests must use a designated root tests category or a package/tool test or typetest directory.',
      });
    const underSource = file.split('/').includes('src');
    if (test && underSource)
      diagnostics.push({
        ruleId: 'STRUCT-006',
        path: file,
        message: 'Test source must not be stored under a production src directory.',
      });
    if (!test && !isAuthorizedSource(file, authorized))
      diagnostics.push({
        ruleId: 'STRUCT-007',
        path: file,
        message: 'Production TypeScript must live under an authorized src directory.',
      });
  }
  return diagnostics;
}
