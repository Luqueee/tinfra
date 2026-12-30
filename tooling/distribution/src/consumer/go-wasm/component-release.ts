/**
 * Rehearses a first-party component release with the Go analyzer as the component: locks it,
 * prepares it twice in different directories, compares the bytes and publishes to a host in this
 * process. Publishes nothing and changes nothing in `packages/tinfra/analyzer`.
 *
 * Usage: component-release.ts, after `bun run build`, with the pinned Go on PATH.
 */
import { Effect, Schema } from 'effect';
import { cp, readdir, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compile, prepareRelease, publishRelease, temporary } from '../../components';
import type { ReleaseHost } from '../../components';
import { exec } from '../../process';

const root = resolve(import.meta.dir, '../../../../..');
const analyzer = join(root, 'packages/tinfra/analyzer');
const built = join(analyzer, 'build');
const id = 'go-analyzer';
const goVersion = 'go1.27.4';

const recipe = {
  toolchain: [{ run: ['go', 'version'], prints: goVersion }],
  env: {
    GOOS: 'js',
    GOARCH: 'wasm',
    CGO_ENABLED: '0',
    GOTOOLCHAIN: 'local',
    GOFLAGS: '-mod=readonly',
    GOWORK: 'off',
  },
  steps: [
    [
      'go',
      'build',
      '-trimpath',
      '-buildvcs=false',
      '-ldflags=-s -w',
      '-o',
      'build/analyzer.wasm',
      './cmd/tinfra-go-discovery',
    ],
  ],
  output: 'build',
};

const decodeRecord = Schema.decodeUnknownSync(
  Schema.Struct({ modules: Schema.Array(Schema.String) }),
);

/** The declaration, with the licences the analyzer build collected for Go and each module. */
async function declaration(component: string): Promise<string> {
  const notices = await Array.fromAsync(new Bun.Glob('licenses/**/*').scan({ cwd: component }));
  const { modules } = decodeRecord(await Bun.file(join(built, 'analyzer.json')).json());
  const licensed = (name: string, version: string, directory: string) => ({
    name,
    version,
    license: 'BSD-3-Clause',
    notices: notices.filter((path) => path.startsWith(`licenses/${directory}/`)),
  });
  const packages = [
    licensed('go', goVersion.slice(2), 'go'),
    ...modules.map((module) => {
      const [name = '', version = ''] = module.split('@');
      return licensed(name, version.slice(1), module);
    }),
  ];
  const manifest = {
    version: '0.0.0',
    license: 'MIT',
    notices: ['LICENSE', ...notices],
    files: ['LICENSE', ...notices, { path: 'analyzer.wasm', from: 'build/analyzer.wasm' }],
    packages,
  };
  const sdk = pathToFileURL(join(root, 'packages/tinfra/dist/runtime/index.js')).href;
  return `import { defineComponent, componentSources } from ${JSON.stringify(sdk)};
export default defineComponent({ id: '${id}', source: componentSources.local(), manifest: ${JSON.stringify(manifest)} });
`;
}

/** The analyzer's sources as `components/<id>/` would hold them, locked like an author does it. */
async function writeComponent(component: string): Promise<void> {
  const excluded = new Set([built, join(analyzer, 'test')]);
  await cp(analyzer, component, { recursive: true, filter: (path) => !excluded.has(path) });
  await cp(join(built, 'licenses'), join(component, 'licenses'), { recursive: true });
  await cp(join(root, 'LICENSE'), join(component, 'LICENSE'));
  await Bun.write(join(component, 'recipe.json'), JSON.stringify(recipe));
  await Bun.write(join(component, 'components.mjs'), await declaration(component));
  await compile(component);
  const cli = join(root, 'packages/cli/dist/commands/bin.js');
  exec(process.execPath, [cli, 'component', 'lock', 'components.mjs'], {
    cwd: component,
    stdio: 'inherit',
  });
  await rm(join(component, 'build'), { recursive: true });
}

/** An immutable release host that lives as long as the rehearsal. */
function localHost(): ReleaseHost {
  const releases = new Map<string, { draft: boolean; assets: Map<string, Uint8Array> }>();
  const get = (tag: string) => {
    const release = releases.get(tag);
    if (!release) throw new Error(`No release ${tag}`);
    return release;
  };
  return {
    async find(tag) {
      const release = releases.get(tag);
      if (!release) return undefined;
      const { draft, assets } = release;
      return { draft, immutable: !draft, assets: [...assets.keys()] };
    },
    async tagExists(tag) {
      return releases.get(tag)?.draft === false;
    },
    async createDraft({ tag }) {
      releases.set(tag, { draft: true, assets: new Map() });
    },
    async upload(tag, files) {
      for (const path of files) get(tag).assets.set(basename(path), await Bun.file(path).bytes());
    },
    async download(tag, name) {
      const bytes = get(tag).assets.get(name);
      if (!bytes) throw new Error(`No asset ${name} in ${tag}`);
      return bytes;
    },
    async publish(tag) {
      get(tag).draft = false;
    },
    async deleteDraft(tag) {
      releases.delete(tag);
    },
  };
}

async function identical(first: string, second: string): Promise<readonly string[]> {
  const names = (await readdir(first)).toSorted();
  for (const name of names) {
    const bytes = await Bun.file(join(first, name)).bytes();
    if (Buffer.compare(bytes, await Bun.file(join(second, name)).bytes()) !== 0)
      throw new Error(`${name} differs between two preparations`);
  }
  return names;
}

async function rehearse(work: string): Promise<void> {
  const component = join(work, id);
  await writeComponent(component);
  const elsewhere = join(work, 'a-longer-directory-name', id);
  await cp(component, elsewhere, { recursive: true });
  const [first, second] = [join(work, 'first'), join(work, 'second')];
  await prepareRelease(component, first);
  await prepareRelease(elsewhere, second);
  const names = await identical(first, second);
  const host = localHost();
  const sourceSha = '0'.repeat(40);
  const once = await publishRelease({ directory: first, sourceSha }, host);
  const again = await publishRelease({ directory: second, sourceSha }, host);
  if (!once.published || again.published) throw new Error('Publishing is not idempotent');
  console.log(`component release rehearsal: ${once.tag} with ${names.join(' and ')}`);
}

if (!(await Bun.file(join(built, 'licenses/go/LICENSE')).exists()))
  throw new Error('Run `bun run build` first, with a Go toolchain that ships its LICENSE');
await Effect.runPromise(
  Effect.scoped(
    temporary('tinfra-component-release-').pipe(
      Effect.flatMap((work) => Effect.promise(() => rehearse(work))),
    ),
  ),
);
