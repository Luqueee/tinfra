import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import { loadDefaultExport } from '../../../src/project/config/file';
import { checkProjects, generateProjects } from '../../../src/project/generation/generate';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** An OpenAPI document with one operation per name. */
const document = (...names: readonly string[]) =>
  JSON.stringify({
    openapi: '3.1.0',
    paths: Object.fromEntries(
      names.map((name) => [
        `/${name}`,
        {
          get: {
            operationId: name,
            responses: {
              200: {
                description: 'ok',
                content: { 'application/json': { schema: { type: 'string' } } },
              },
            },
          },
        },
      ]),
    ),
  });

const imports = `import { tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { service } from 'tinfra/resources';
const app = () =>
  service({ command: ['true'], endpoints: { url: { protocol: 'http' } }, ready: { type: 'http', path: '/' } });
const source = (file: string) => ({ kind: 'openapi' as const, files: [file] });
`;

const binding = (name: string) =>
  `.bind('${name}', app(), { source: source('${name}.json'), client: http.bindGenerated(), clients: { admin: http.bindGenerated() } })`;

/** `include` does not move the source paths of a project, so each one names them from the root. */
const includedProject = (name: string) =>
  `${imports}export default tinfra${binding('api').replace("'api.json'", `'${name}/api.json'`)};\n`;

const shop = `${imports}export default tinfra
  .bind('db', app(), { client: async () => ({ count: (table: string) => table.length }) })
  ${binding('orders')}
  ${binding('accounts')};
`;

async function write(directory: string, files: Readonly<Record<string, string>>) {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), content);
  }
}

/** A consumer package that has only `tinfra` installed. */
async function consumer(files: Readonly<Record<string, string>>) {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-view-'));
  roots.push(cwd);
  await mkdir(join(cwd, 'node_modules'));
  await symlink(resolve('packages/tinfra'), join(cwd, 'node_modules/tinfra'), 'dir');
  await write(cwd, { 'package.json': '{"type":"module"}', ...files });
  return cwd;
}

const shopFiles = {
  'tinfra.config.ts': shop,
  'orders.json': document('createOrder'),
  'accounts.json': document('getMe'),
};

/** An editor on `use.ts`: what it offers after each `/*name*\/` marker, and what it rejects. */
function editor(cwd: string, code: string) {
  const file = join(cwd, 'use.ts');
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ESNext,
    strict: true,
    noEmit: true,
    types: ['node'],
    typeRoots: [resolve('node_modules/@types')],
  };
  let version = 0;
  const service = ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => options,
    getScriptFileNames: () => [file],
    getScriptVersion: (name) =>
      name === file ? '0' : `${ts.sys.getModifiedTime?.(name)?.getTime()}.${version}`,
    getProjectVersion: () => String(version),
    getScriptSnapshot: (name) => {
      const text = name === file ? code : ts.sys.readFile(name);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => cwd,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
  });
  return {
    offered: (marker: string) => {
      version += 1;
      const at = code.indexOf(`/*${marker}*/`);
      const found = service.getCompletionsAtPosition(file, at, {});
      return (found?.entries ?? [])
        .filter((entry) => entry.kind !== ts.ScriptElementKind.warning)
        .map((entry) => entry.name)
        .toSorted();
    },
    errors: () => {
      version += 1;
      const program = service.getProgram();
      if (!program) throw new Error('The language service has no program');
      return ts
        .getPreEmitDiagnostics(program)
        .map((found) => ts.flattenDiagnosticMessageText(found.messageText, '\n'));
    },
  };
}

const use = `import { project } from './.tinfra/project.mjs';
const { values } = await project.runtime.session(['db', 'orders', 'accounts']);
values.db.client./*db*/count('orders');
values.orders.client./*orders*/createOrder;
values.orders.clients.admin./*admin*/createOrder;
values.accounts.client./*accounts*/getMe;
`;

const generate = (cwd: string, project?: string) =>
  generateProjects({ cwd, ...(project ? { project } : {}) });

it.each([
  ['orders', 'accounts'],
  ['accounts', 'orders'],
])('gains the types of %s, then of %s, in one view', { timeout: 60_000 }, async (first, second) => {
  const cwd = await consumer(shopFiles);
  const ide = editor(cwd, use);
  const operation = { orders: 'createOrder', accounts: 'getMe' } as Record<string, string>;
  await generate(cwd, first);
  expect(ide.offered('db')).toEqual(['count']);
  expect(ide.offered(first)).toEqual([operation[first]]);
  expect(ide.offered(second)).toEqual([]);
  expect(ide.errors().join('\n')).toContain('unknown');
  await generate(cwd, second);
  expect(ide.offered('orders')).toEqual(['createOrder']);
  expect(ide.offered('admin')).toEqual(['createOrder']);
  expect(ide.offered('accounts')).toEqual(['getMe']);
  expect(ide.errors()).toEqual([]);
  await write(cwd, { 'orders.json': document('cancelOrder', 'createOrder') });
  await generate(cwd, 'orders');
  expect(ide.offered('orders')).toEqual(['cancelOrder', 'createOrder']);
  expect(ide.offered('accounts')).toEqual(['getMe']);
});

it('types and runs an override of a generated binding', { timeout: 60_000 }, async () => {
  const cwd = await consumer({
    ...shopFiles,
    'run.mjs': `import { createServer } from 'node:http';
import { once } from 'node:events';
import { external } from 'tinfra/resources';
import { project } from './.tinfra/project.mjs';
const server = createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify('override ' + request.url));
});
await once(server.listen(0, '127.0.0.1'), 'listening');
const url = 'http://127.0.0.1:' + server.address().port;
const fake = project.with({ orders: external({ url }, { endpoints: { url: { protocol: 'http' } } }) });
let reply;
{
  await using session = await fake.runtime.session(['orders']);
  reply = await session.values.orders.client.createOrder.call({});
}
server.close();
export default { reply };
`,
  });
  await generate(cwd);
  const ide = editor(
    cwd,
    `import { external } from 'tinfra/resources';
import { project } from './.tinfra/project.mjs';
const fake = project.with({ orders: external({ url: 'http://x' }, { endpoints: { url: { protocol: 'http' } } }) });
const { values } = await fake.runtime.session(['orders']);
values.orders.client./*orders*/createOrder;
`,
  );
  expect(ide.errors()).toEqual([]);
  expect(ide.offered('orders')).toEqual(['createOrder']);
  vi.stubEnv('TINFRA_OUTPUT_PROJECT', cwd);
  vi.stubEnv('TINFRA_OUTPUT_ROOT', '.tinfra');
  try {
    expect(await loadDefaultExport(join(cwd, 'run.mjs'), cwd)).toEqual({
      reply: 'override /createOrder',
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('keeps both bindings of concurrent generations', { timeout: 60_000 }, async () => {
  const cwd = await consumer(shopFiles);
  await Promise.all([generate(cwd, 'orders'), generate(cwd, 'accounts')]);
  expect(editor(cwd, use).errors()).toEqual([]);
  expect((await checkProjects({ cwd })).flatMap(({ stale }) => stale)).toEqual([]);
});

it('drops an absent or broken sibling and a removed binding', { timeout: 60_000 }, async () => {
  const cwd = await consumer(shopFiles);
  await generate(cwd);
  const ide = editor(cwd, use);
  const declarations = join(cwd, '.tinfra/contracts/accounts.d.mts');
  await writeFile(declarations, `${await readFile(declarations, 'utf8')}export {`);
  await generate(cwd, 'orders');
  expect(ide.offered('orders')).toEqual(['createOrder']);
  expect(ide.offered('accounts')).toEqual([]);
  expect(await readFile(declarations, 'utf8')).toMatch(/export \{$/);
  await rm(join(cwd, '.tinfra/contracts/accounts.d.mts'));
  await rm(join(cwd, '.tinfra/contracts/accounts.mjs'));
  await generate(cwd, 'orders');
  await write(cwd, {
    'load.mjs': `import { project } from './.tinfra/project.mjs';\nexport default { start: typeof project.start };\n`,
  });
  expect(await loadDefaultExport(join(cwd, 'load.mjs'), cwd)).toEqual({ start: 'function' });
  await write(cwd, { 'tinfra.config.ts': shop.replace(binding('accounts'), '') });
  await generate(cwd);
  expect(await readFile(join(cwd, '.tinfra/project.d.mts'), 'utf8')).not.toContain('getMe');
});

it('checks only the bindings that a run is restricted to', { timeout: 60_000 }, async () => {
  const cwd = await consumer(shopFiles);
  await generate(cwd, 'orders');
  await rm(join(cwd, 'accounts.json'));
  const checked = await checkProjects({ cwd, only: ['orders'] });
  expect(checked.flatMap(({ stale }) => stale)).toEqual([]);
});

it(
  'keeps the contract of each project that shares a binding name',
  { timeout: 60_000 },
  async () => {
    const cwd = await consumer({
      'tinfra.config.ts': `import { tinfra } from 'tinfra';
import shop from './shop/tinfra.config.js';
import billing from './billing/tinfra.config.js';
export default tinfra.include('shop', shop).include('billing', billing);
`,
      'shop/tinfra.config.ts': includedProject('shop'),
      'shop/api.json': document('order'),
      'billing/tinfra.config.ts': includedProject('billing'),
      'billing/api.json': document('charge'),
    });
    const ide = editor(
      cwd,
      `import { project } from './.tinfra/project.mjs';
import { contract } from './.tinfra/contracts/shop-api.mjs';
const { values } = await project.runtime.session(['shop-api', 'billing-api']);
values['shop-api'].client./*shop*/order;
values['billing-api'].client./*billing*/charge;
contract./*direct*/order;
`,
    );
    await generate(cwd);
    expect(ide.offered('shop')).toEqual(['order']);
    expect(ide.offered('billing')).toEqual(['charge']);
    expect(ide.offered('direct')).toEqual(['order']);
    expect(ide.errors()).toEqual([]);
  },
);

it(
  'refuses the view of another project, before writing anything',
  { timeout: 60_000 },
  async () => {
    const api = `${imports}export default tinfra${binding('api')};\n`;
    const cwd = await consumer({
      'tinfra.config.ts': `${imports}export default Object.assign(tinfra${binding('api')}, { output: 'nested/.tinfra' });\n`,
      'api.json': document('outer'),
      'nested/tinfra.config.ts': api,
      'nested/api.json': document('inner'),
    });
    await generate(join(cwd, 'nested'));
    const contract = join(cwd, 'nested/.tinfra/contracts/api.mjs');
    const before = await readFile(contract, 'utf8');
    await expect(generate(cwd)).rejects.toThrow(
      new RegExp(`view of .*nested/tinfra.config.ts, not of .*tinfra.config.ts`),
    );
    expect(await readFile(contract, 'utf8')).toBe(before);
  },
);

/** A web project whose browser goes nowhere: each tab only remembers its address. */
const site = `import { tinfra } from 'tinfra';
import { web } from 'tinfra/protocols';
import { external } from 'tinfra/resources';
const capabilities = { request: false, response: false };
const tab = () => {
  let current = 'about:blank';
  return { native: null, goto: async (to: string) => { current = to; }, url: () => current, close: async () => {} };
};
const driver = {
  name: 'fake',
  bodyCapabilities: capabilities,
  launch: async () => ({
    bodyCapabilities: capabilities,
    newContext: async () => ({ events: (async function* () {})(), newPage: async () => tab(), close: async () => {} }),
    close: async () => {},
  }),
};
const app = external({ url: 'http://example.test' }, { endpoints: { url: { protocol: 'http' } } });
export default tinfra.bind('site', app, { source: { kind: 'web', path: 'shop/web.json' }, client: web.bind(driver as never) });
`;

const webContract = JSON.stringify({
  version: 1,
  protocol: 'web',
  pages: [
    {
      id: 'home',
      path: '/home',
      provenance: { kind: 'declared', source: 'web.json' },
      elements: [
        {
          id: 'title',
          provenance: { kind: 'declared', source: 'web.json' },
          locator: { by: 'testId', id: 'title' },
        },
      ],
    },
  ],
});

it(
  'generates the model of an included web binding under its prefixed name, and web.bind reads it',
  { timeout: 60_000 },
  async () => {
    const cwd = await consumer({
      'tinfra.config.ts': `import { tinfra } from 'tinfra';
import shop from './shop/tinfra.config.js';
export default tinfra.include('shop', shop);
`,
      'shop/tinfra.config.ts': site,
      'shop/web.json': webContract,
    });
    await generate(cwd);
    const ide = editor(
      cwd,
      `import { project } from './.tinfra/project.mjs';
const { values } = await project.runtime.session(['shop-site']);
const home = await values['shop-site'].client.open('home');
home.ui./*ui*/title;
`,
    );
    expect(ide.offered('ui')).toEqual(['title']);
    expect(ide.errors()).toEqual([]);
    await write(cwd, {
      'run.mjs': `import project from './tinfra.config.ts';
await using env = await project.start({ needs: ['shop-site'] });
const home = await env.values['shop-site'].client.open('home');
export default { at: home.url() };
`,
    });
    vi.stubEnv('TINFRA_OUTPUT_PROJECT', cwd);
    vi.stubEnv('TINFRA_OUTPUT_ROOT', '.tinfra');
    try {
      expect(await loadDefaultExport(join(cwd, 'run.mjs'), cwd)).toEqual({
        at: 'http://example.test/home',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  },
);
