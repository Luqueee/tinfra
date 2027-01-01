import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifacts } from 'tinfra/codegen';
import { checkProjects } from 'tinfra/project';

const cwd = await realpath(fileURLToPath(new URL('.', import.meta.url)));
const rootPath = resolve(cwd, '.tinfra');
const samePath = (a: string, b: string) =>
  a === b || (process.platform === 'win32' && a.toLowerCase() === b.toLowerCase());
const names = ['discovery.json', 'web.json', 'web.ts'];
const bundle: unknown = JSON.parse(
  await readFile(new URL('saved-observation.json', import.meta.url), 'utf8'),
);
if (
  typeof bundle !== 'object' ||
  bundle === null ||
  !names.every((name) => typeof Reflect.get(bundle, name) === 'string') ||
  typeof Reflect.get(bundle, 'tinfra-manifest.json') !== 'string'
)
  throw new Error('Invalid saved observation bundle');
const observation = bundle;
function content(name: string): string {
  const value: unknown = Reflect.get(observation, name);
  if (typeof value !== 'string') throw new Error('Invalid saved observation bundle');
  return value;
}
const manifest: unknown = JSON.parse(content('tinfra-manifest.json'));
if (
  typeof manifest !== 'object' ||
  manifest === null ||
  !('files' in manifest) ||
  typeof manifest.files !== 'object' ||
  manifest.files === null ||
  !('sources' in manifest) ||
  !Array.isArray(manifest.sources) ||
  manifest.sources.length !== 1
)
  throw new Error('Invalid saved observation manifest');
const hashes = manifest.files;
const source: unknown = manifest.sources[0];
if (
  typeof source !== 'object' ||
  source === null ||
  !('id' in source) ||
  source.id !== 'tinfra:automatic-web-discovery' ||
  !('sha256' in source) ||
  typeof source.sha256 !== 'string' ||
  !names.every(
    (name) =>
      createHash('sha256').update(content(name)).digest('hex') === Reflect.get(hashes, name),
  )
)
  throw new Error('Invalid saved observation hashes');

await mkdir(rootPath, { recursive: true });
const root = await realpath(rootPath);
if (!(await lstat(rootPath)).isDirectory() || !samePath(root, rootPath))
  throw new Error('Unsafe generated artifact root');
const output = resolve(root, 'routerSite');
const exists = await lstat(output).then(
  () => true,
  (error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  },
);
if (exists && (!(await lstat(output)).isDirectory() || !samePath(await realpath(output), output)))
  throw new Error('Unsafe generated artifact directory');
if (!exists) {
  const files = Object.fromEntries(names.map((name) => [name, content(name)]));
  await artifacts.writeNew(
    {
      files,
      generator: 'tinfra-web-model-3',
      dependencies: {},
      sources: [{ id: source.id, sha256: source.sha256 }],
    },
    output,
  );
}
// The project view sits next to the binding directory and is not one of its files.
for (const name of ['project.d.mts', 'project.mjs'])
  await writeFile(resolve(root, name), content(name), { flag: 'wx' }).catch((error: unknown) => {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  });
const checked = await checkProjects({ cwd, project: 'routerSite' });
if (
  !checked.some(({ project, unknown }) => project === 'routerSite' && unknown?.length) ||
  checked.some(({ stale }) => stale.length > 0)
)
  throw new Error(
    'Saved observation is missing, modified, or incompatible; existing files were not replaced',
  );
console.warn(
  'Using historical web evidence; current live state and application/service changes were not verified.',
);
