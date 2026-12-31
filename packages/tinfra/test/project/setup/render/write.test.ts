import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProjectError } from '../../../../src/project/setup/errors';
import { plan, ref, secret } from '../../../../src/project/setup/manifest';
import type { Manifest } from '../../../../src/project/setup/manifest';
import { write } from '../../../../src/project/setup/render/write';
import { project } from '../inspect/files/project';

const health = { type: 'http', path: '/health' } as const;

const manifest = (): Manifest =>
  plan()
    .service('billing', {
      cwd: 'services/billing',
      command: ['./target/release/server', '--name', 'it\'s "quoted"\n${x} `tick`'],
      listen: { env: 'BASE_PORT' },
      env: {
        MONGO_HOST: ref('mongo', 'host'),
        ADMIN_API_TOKEN: secret('ADMIN_API_TOKEN'),
      },
      ready: health,
    })
    .container('mongo', {
      image: 'mongo:7',
      endpoints: { url: { protocol: 'mongodb', port: 27017 } },
      expose: { url: 'mongodb://{host}:{port}/db', host: '{host}', at: '{address}' },
    })
    .database('db-main', {
      engine: 'postgres',
      container: { image: 'postgres:16' },
      database: 'shop',
      isolate: 'test',
    });

async function config(text?: string) {
  const dir = await project(text === undefined ? {} : { 'tinfra.config.ts': text });
  return { dir, file: join(dir, 'tinfra.config.ts') };
}

describe('write: a new file', () => {
  it('renders every binding after what it needs, with escaped strings and no secret value', async () => {
    const { file } = await config();
    process.env.ADMIN_API_TOKEN = 'hunter2';
    try {
      expect(await write(manifest(), file)).toEqual({
        status: 'created',
        file,
        added: ['db-main', 'mongo', 'billing'],
        skipped: [],
      });
    } finally {
      delete process.env.ADMIN_API_TOKEN;
    }
    const text = await readFile(file, 'utf8');
    expect(text).not.toContain('hunter2');
    expect(text).toContain("ADMIN_API_TOKEN: required('ADMIN_API_TOKEN')");
    expect(text).toContain("MONGO_HOST: ref(mongo, 'host')");
    expect(text).toContain("'it\\'s \"quoted\"\\u000a${x} `tick`'");
    expect(text).toContain("cwd: fileURLToPath(new URL('./services/billing', import.meta.url))");
    expect(text).toContain("url: { protocol: 'mongodb', port: 27017 }");
    expect(text).toContain('url: ({ host, port }) => `mongodb://${host}:${port}/db`,');
    expect(text).toContain('at: ({ host, port }) => `${host}:${port}`,');
    expect(text).toContain("container: { image: 'postgres:16' }");
    expect(text).toContain("listen: { env: 'BASE_PORT' }");
    expect(text).toContain("{ isolate: 'test' }");
    expect(text.indexOf("'db-main'")).toBeLessThan(text.indexOf("'mongo'"));
    expect(text.indexOf("'mongo'")).toBeLessThan(text.indexOf("'billing'"));
    expect(text).toMatch(
      /^import \{ fileURLToPath \} from 'node:url';\nimport \{ ref, tinfra \} from 'tinfra';\nimport \{ docker \} from 'tinfra\/engines';\nimport \{ container, postgres, service \} from 'tinfra\/resources';/,
    );
  });

  it('renders only the explicitly selected web driver without a manual contract file', async () => {
    const { file } = await config();
    const site = plan().service('site', {
      command: ['npm', 'run', 'dev'],
      listen: { port: 3100 },
      ready: { type: 'http', path: '/' },
      webClient: { driver: 'playwright' },
    });
    await write(site, file);
    const text = await readFile(file, 'utf8');
    expect(text).toContain(
      "import { tinfra, webClient } from 'tinfra';\nimport { playwright } from 'tinfra/engines';\nimport { service } from 'tinfra/resources';",
    );
    expect(text).toContain("clientScope: 'test'");
    expect(text).toContain('driver: playwright()');
    expect(text).toContain("model: 'site'");
    expect(text).toContain('listen: { port: 3100 }');
    expect(text).not.toContain('web-contract.json');
  });

  it('does not infer a browser driver when the manifest does not select one', async () => {
    const { file } = await config();
    await write(
      plan().service('site', {
        command: ['npm', 'run', 'dev'],
        listen: { port: 3100 },
        ready: { type: 'http', path: '/' },
      }),
      file,
    );
    const text = await readFile(file, 'utf8');
    expect(text).not.toMatch(/\b(?:playwright|puppeteer|webClient)\b/);
  });

  it('gives the same file for the same manifest, whatever the order it was declared in', async () => {
    const first = await config();
    const second = await config();
    const reversed: Manifest = { version: 2, bindings: manifest().bindings.toReversed() };
    await write(manifest(), first.file);
    await write(reversed, second.file);
    expect(await readFile(second.file, 'utf8')).toBe(await readFile(first.file, 'utf8'));
  });

  it('refuses an invalid manifest, naming every problem, and writes nothing', async () => {
    const { dir, file } = await config();
    const error = await write(plan().service('Bad', { command: [], ready: health }), file).catch(
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(ProjectError);
    expect(error instanceof ProjectError && error.code).toBe('invalid_manifest');
    expect(error instanceof Error && error.message).toContain('bad-name');
    expect(error instanceof Error && error.message).toContain('empty-command');
    expect(await readdir(dir)).toEqual([]);
  });

  it('refuses a manifest version it does not know', async () => {
    const { file } = await config();
    for (const version of [1, 3]) {
      const other = { ...manifest(), version };
      await expect(Reflect.apply(write, undefined, [other, file])).rejects.toMatchObject({
        code: 'unsupported_version',
        message: `Manifest version ${version} is not supported`,
      });
    }
  });
});

describe('write: readiness', () => {
  it('renders readiness groups with their conditions and shared time limit', async () => {
    const { file } = await config();
    const ready = {
      all: [
        { type: 'imageHealth' },
        {
          any: [
            { type: 'exec', command: ['ok'] },
            { type: 'http', path: '/', status: 204 },
          ],
        },
      ],
      timeoutMs: 5000,
    } as const;
    const endpoints = { api: { protocol: 'http', port: 80 } };
    await write(plan().container('c', { image: 'x', endpoints, ready }), file);
    expect((await readFile(file, 'utf8')).replace(/\s+/g, ' ')).toContain(
      "ready: { all: [{ type: 'imageHealth' }, { any: [{ type: 'exec', command: ['ok'] }, { type: 'http', path: '/', status: 204 }] }], timeoutMs: 5000 }",
    );
  });
});

describe('write: an existing file', () => {
  const existing = `import { tinfra } from 'tinfra';
import { docker } from 'tinfra/engines';
import { container } from 'tinfra/resources';

// my own config
const t = tinfra
  .use(docker())
  .bind('mongo', container({ image: 'mongo:6', endpoints: {} })); // keep me

export default t;
`;

  it('adds only the bindings the chain does not have, keeping the rest as it was', async () => {
    const { file } = await config(existing);
    const result = await write(manifest(), file);
    expect(result).toEqual({
      status: 'updated',
      file,
      added: ['db-main', 'billing'],
      skipped: ['mongo'],
    });
    const text = await readFile(file, 'utf8');
    expect(text).toContain(
      "// my own config\nconst t = tinfra\n  .use(docker())\n  .bind('mongo', container({ image: 'mongo:6', endpoints: {} }))",
    );
    expect(text).toContain("image: 'mongo:6'");
    expect(text.match(/\.use\(docker\(\)\)/g)).toHaveLength(1);
    expect(text.match(/'mongo'/g)).toHaveLength(1);
    expect(text).toContain("import { ref } from 'tinfra';");
    expect(text).toContain("import { postgres, service } from 'tinfra/resources';");
    expect(text.match(/import \{ docker \}/g)).toHaveLength(1);
    expect(text).toContain('const required = ');
    expect(text.endsWith('export default t;\n')).toBe(true);
  });

  it('does not import again a name the file already takes from another tinfra entry', async () => {
    const { file } = await config(`import { tinfra, postgres } from 'tinfra';

export default tinfra.bind('mongo', postgres());
`);
    await write(manifest(), file);
    const text = await readFile(file, 'utf8');
    expect(text.match(/\bpostgres\b(?=[^\n]*from 'tinfra)/g)).toHaveLength(1);
    expect(text).toContain("import { service } from 'tinfra/resources';");
  });

  it('is unchanged when everything is already bound', async () => {
    const { file } = await config(existing);
    const only = plan().container('mongo', {
      image: 'mongo:7',
      endpoints: { url: { protocol: 'mongodb', port: 27017 } },
    });
    expect((await write(only, file)).status).toBe('unchanged');
    expect(await readFile(file, 'utf8')).toBe(existing);
  });

  it('does not touch a file whose shape it cannot extend and prints what to add', async () => {
    const odd = "import { tinfra } from 'tinfra';\nexport default makeConfig(tinfra);\n";
    const { dir, file } = await config(odd);
    const result = await write(manifest(), file);
    expect(result.status).toBe('printed');
    expect(result.text).toContain("'billing'");
    expect(await readFile(file, 'utf8')).toBe(odd);
    expect(await readdir(dir)).toEqual(['tinfra.config.ts']);
  });

  it('refuses when the file is not what the caller read, and leaves it and the directory alone', async () => {
    const { dir, file } = await config(existing);
    await writeFile(file, `${existing}// edited meanwhile\n`);
    await expect(write(manifest(), file, { read: existing })).rejects.toMatchObject({
      code: 'file_changed',
    });
    expect(await readFile(file, 'utf8')).toBe(`${existing}// edited meanwhile\n`);
    expect(await readdir(dir)).toEqual(['tinfra.config.ts']);
    const created = await config();
    await expect(write(manifest(), created.file, { read: 'something' })).rejects.toMatchObject({
      code: 'file_changed',
    });
  });

  it('writes when the file is what the caller read, and leaves no temporary file', async () => {
    const { dir, file } = await config(existing);
    expect((await write(manifest(), file, { read: existing })).status).toBe('updated');
    expect(await readdir(dir)).toEqual(['tinfra.config.ts']);
  });
});
it('adds an explicitly selected web service without running it or replacing an existing source', async () => {
  const input = `import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';
const t = tinfra.bind('api', external({ url: 'http://127.0.0.1:1' }), {
  source: { kind: 'express', root: '.', entry: 'server.ts', operation: { id: 'health', path: '/health' } },
});
export default t;
`;
  const { dir, file } = await config(input);
  const app =
    "import express from 'express'; const app = express(); app.get('/health', (_req, res) => res.json({ ok: true }));";
  await writeFile(join(dir, 'server.ts'), app);
  const marker = join(dir, 'service-started');
  const site = plan().service('site', {
    command: [
      process.execPath,
      '-e',
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '')`,
    ],
    listen: { port: 3100 },
    ready: { type: 'http', path: '/' },
    webClient: { driver: 'playwright' },
  });
  const result = await write(site, file);
  expect(result).toMatchObject({ status: 'updated', added: ['site'] });
  const text = await readFile(file, 'utf8');
  expect(text).toContain(
    "source: { kind: 'express', root: '.', entry: 'server.ts', operation: { id: 'health', path: '/health' } }",
  );
  expect(text).toContain("'api'");
  expect(text).toContain("'site'");
  expect(text).toContain('driver: playwright()');
  expect((await readdir(dir)).toSorted()).toEqual(['server.ts', 'tinfra.config.ts']);
  expect(await readFile(join(dir, 'server.ts'), 'utf8')).toBe(app);
});
