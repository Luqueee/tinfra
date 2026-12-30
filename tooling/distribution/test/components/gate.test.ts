import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { defineComponent, componentSources } from 'tinfra/adapters';
import { components } from 'tinfra/project';
import { checkReferences } from '../../src/components';

type PackedComponent = Awaited<ReturnType<typeof components.pack>>[number];
const temporary = tmpdir();
const files = new Map<string, Uint8Array<ArrayBuffer>>();
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) => {
    const bytes = files.get(new URL(request.url).pathname);
    return bytes ? new Response(bytes) : new Response(null, { status: 404 });
  },
});
const base = `http://127.0.0.1:${server.port}/`;
/** Another origin that sends every download to `server`, as GitHub does with its asset hosts. */
const front = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) => Response.redirect(new URL(new URL(request.url).pathname, base).href, 302),
});

const packed = new Map<string, PackedComponent>();
const saved = ['TMPDIR', 'TINFRA_CACHE_DIR', 'XDG_CACHE_HOME'].map(
  (name) => [name, process.env[name]] as const,
);
let work: string;
let root: string;
let scratch: string;
let userCache: string;

async function pack(id: string): Promise<void> {
  const author = join(work, id);
  await mkdir(author);
  await writeFile(join(author, 'index.mjs'), `export default '${id}';\n`);
  await writeFile(join(author, 'NOTICE'), 'notice');
  const manifest = {
    version: '1.0.0',
    license: 'MIT',
    notices: ['NOTICE'],
    files: ['index.mjs', 'NOTICE'],
    entry: 'index.mjs',
    runtimes: ['node'],
  } as const;
  const options = {
    cwd: author,
    components: [defineComponent({ id, source: componentSources.local(), manifest })],
  };
  await components.lock(options);
  await components.build(options);
  const [result] = await components.pack(options);
  if (!result) throw new Error(`${id} was not packed`);
  packed.set(id, result);
}

function component(id: string): PackedComponent {
  const found = packed.get(id);
  if (!found) throw new Error(`${id} was not packed`);
  return found;
}

/** Makes the release of one component downloadable. */
async function publish(id: string): Promise<void> {
  const { archive } = component(id);
  files.set(`/components-${id}-v1.0.0/${basename(archive)}`, await readFile(archive));
}

/** Stores the descriptor where the SDK would reference it. */
async function reference(id: string, name = `${id}-1.0.0.json`): Promise<void> {
  const directory = join(root, 'packages/tinfra/components');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name), await readFile(component(id).descriptor));
}

beforeAll(async () => {
  work = await mkdtemp(join(temporary, 'tinfra-gate-'));
  for (const id of ['good', 'ghost', 'changed']) await pack(id);
});

beforeEach(async () => {
  files.clear();
  const directory = await mkdtemp(join(work, 'case-'));
  root = join(directory, 'root');
  scratch = join(directory, 'tmp');
  userCache = join(directory, 'user-cache');
  for (const path of [root, scratch, userCache]) await mkdir(path);
  process.env['TMPDIR'] = scratch;
  process.env['XDG_CACHE_HOME'] = userCache;
  process.env['TINFRA_CACHE_DIR'] = join(userCache, 'explicit');
});

afterEach(async () => {
  const [left, written, selected] = [
    await readdir(scratch),
    await readdir(userCache),
    process.env['TINFRA_CACHE_DIR'],
  ];
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  expect(left).toEqual([]);
  expect(written).toEqual([]);
  expect(selected).toBe(join(userCache, 'explicit'));
});

afterAll(async () => {
  await server.stop(true);
  await front.stop(true);
  await rm(work, { recursive: true, force: true });
});

const failure = (options: Parameters<typeof checkReferences>[1]) =>
  checkReferences(root, options).then(
    () => '',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

it('has nothing to check without descriptors', async () => {
  await checkReferences(root);
  await mkdir(join(root, 'packages/tinfra/components'), { recursive: true });
  await checkReferences(root);
});

it('accepts a published reference, directly and through an allowed redirect', async () => {
  await publish('good');
  await reference('good');
  await checkReferences(root, { base });
  const redirected = `http://127.0.0.1:${front.port}/`;
  expect(await failure({ base: redirected, redirects: [] })).toContain('unauthorised origin');
  await checkReferences(root, { base: redirected, redirects: [new URL(base).origin] });
});

it('lists every bad reference with its tag and reason', async () => {
  await publish('good');
  await reference('good');
  await reference('good', 'good-2.0.0.json');
  await reference('ghost');
  await publish('changed');
  await reference('changed');
  const path = '/components-changed-v1.0.0/changed-1.0.0.tgz';
  files.set(
    path,
    (files.get(path) ?? new Uint8Array()).map((byte) => byte ^ 1),
  );
  await writeFile(join(root, 'packages/tinfra/components/broken-1.0.0.json'), '{');

  const [, ...lines] = (await failure({ base })).split('\n');
  expect(lines).toHaveLength(4);
  const [broken, changed, ghost, misnamed] = lines;
  expect(broken).toMatch(/^- broken-1\.0\.0\.json \(no release tag\): .*JSON/);
  expect(changed).toStartWith(
    '- changed-1.0.0.json (components-changed-v1.0.0): Archive does not match its descriptor',
  );
  expect(ghost).toMatch(
    /^- ghost-1\.0\.0\.json \(components-ghost-v1\.0\.0\): .*server answered 404/,
  );
  expect(misnamed).toBe(
    '- good-2.0.0.json: the descriptor is for good 1.0.0, name it good-1.0.0.json',
  );
});
