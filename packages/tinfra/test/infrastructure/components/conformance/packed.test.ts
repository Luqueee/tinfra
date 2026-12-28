import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { components, localFiles } from '../../../../src/infrastructure/components';
import { packedChecks } from '../../../../src/infrastructure/components/conformance/packed';

const runtimes = ['node', 'bun'] as const;
const made: string[] = [];

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function temporary() {
  const dir = await mkdtemp(join(tmpdir(), 'conformance-test-'));
  made.push(dir);
  return dir;
}

/** Packs a component whose entry is `source`, and returns its descriptor. */
async function packed(source: string, declared?: readonly ['node']) {
  const cwd = await temporary();
  await writeFile(join(cwd, 'index.mjs'), source);
  await writeFile(join(cwd, 'NOTICE'), 'notice');
  const options = {
    cwd,
    components: [
      {
        id: 'sample',
        source: localFiles(),
        manifest: {
          version: '1.0.0',
          license: 'MIT',
          notices: ['NOTICE'],
          files: ['index.mjs', 'NOTICE'],
          entry: 'index.mjs',
          ...(declared ? { runtimes: declared } : {}),
        },
      },
    ],
  };
  await components.lock(options);
  const [result] = await components.pack(await components.build(options).then(() => options));
  if (!result) throw new Error('nothing was packed');
  return result.descriptor;
}

/** A directory whose `node_modules` offers `evil`, which components get extracted under. */
async function hostile() {
  const parent = await temporary();
  await mkdir(join(parent, 'node_modules/evil'), { recursive: true });
  await writeFile(join(parent, 'node_modules/evil/index.js'), 'module.exports = 1;');
  return parent;
}

/** Runs the load check of one runtime and leaves nothing but `evil` in the extraction parent. */
async function load(
  descriptor: string,
  runtime: (typeof runtimes)[number],
  timeoutMs?: number,
): Promise<void> {
  const parent = await hostile();
  const check = packedChecks(
    {
      descriptor,
      ...(process.versions['bun'] ? { runtimes: { bun: process.execPath } } : {}),
      ...(timeoutMs ? { timeoutMs } : {}),
    },
    parent,
  ).find(({ name }) => name.startsWith(`loads on ${runtime}`));
  try {
    await check?.run();
  } finally {
    expect(await readdir(parent)).toEqual(['node_modules']);
  }
}

const required = (specifier: string) =>
  `import { createRequire } from 'node:module';\ncreateRequire(import.meta.url)(${JSON.stringify(specifier)});`;

describe.each(runtimes)('packed component on %s', (runtime) => {
  it('loads when self-contained and uses loopback only', async () => {
    const descriptor = await packed(`
      import http from 'node:http';
      import { connect } from 'node:net';
      const server = http.createServer((request, response) => response.end('ok'));
      await new Promise((done) => server.listen(0, '127.0.0.1', done));
      const { port } = server.address();
      await (await fetch('http://127.0.0.1:' + port)).text();
      await new Promise((done) => connect(port, '127.0.0.1', done).end());
      await new Promise((done) => http.get('http://localhost:' + port, (response) => response.resume().on('end', done)));
    `);
    await load(descriptor, runtime);
  });

  it.each(['evil', '../../node_modules/evil/index.js', 'left-pad'])(
    'fails naming %s when it is not part of the component',
    async (specifier) => {
      const descriptor = await packed(required(specifier));
      await expect(load(descriptor, runtime)).rejects.toThrow(
        `${runtime}: it ended with exit code 70\ntinfra-guard: blocked import of "${specifier}"`,
      );
    },
  );

  it.each([
    ['fetch', "await fetch('http://192.0.2.1/').catch(() => {});"],
    [
      'net',
      "import net from 'node:net';\ntry { net.connect(80, '192.0.2.1').on('error', () => {}); } catch {}",
    ],
    ['http', "import { get } from 'node:http';\nget('http://192.0.2.1/').on('error', () => {});"],
  ])('fails naming the host when it connects outside with %s', async (_, source) => {
    const descriptor = await packed(source);
    await expect(load(descriptor, runtime)).rejects.toThrow(
      'tinfra-guard: blocked connection to "192.0.2.1"',
    );
  });

  it('kills an entry that hangs', async () => {
    const pidFile = join(await temporary(), 'pid');
    const descriptor = await packed(
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nfor (;;) {}`,
    );
    await expect(load(descriptor, runtime, 2000)).rejects.toThrow('took more than 2000 ms');
    const pid = Number(await readFile(pidFile, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

it('passes every check, and a runtime the component does not declare does not apply', async () => {
  const descriptor = await packed('export default 1;', ['node']);
  // The missing executable would fail the bun load if it were attempted.
  const options = { descriptor, runtimes: { bun: join(tmpdir(), 'no-such-bun') } };
  for (const check of packedChecks(options, await temporary())) await check.run();
});
