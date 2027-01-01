import * as processes from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import {
  openApiSourceAdapter,
  typespecSourceAdapter,
} from '../../../../../src/project/generation/adapters';
import { checkProjects, generateProjects } from '../../../../../src/project/generation/generate';
import { prepareBinding } from '../../../../../src/project/generation/prepare';
import { importOpenApi } from '../../../../../src/sources/compiler/importers/openapi';
import { compileDocument } from '../../../../../src/sources/compiler/importers/openapi/compile';

const installed = fileURLToPath(new URL('../../../../../node_modules/@typespec', import.meta.url));

const entry = fileURLToPath(new URL('../../../../../src/index.ts', import.meta.url));
const resources = fileURLToPath(
  new URL('../../../../../src/infrastructure/index.ts', import.meta.url),
);

const header = `import "@typespec/http";
import "@typespec/openapi3";
import "./kind.tsp";
using Http;
using OpenAPI;

@service(#{ title: "Pets" })
namespace Pets;
`;

async function withProject(
  operations: string,
  run: (root: string) => Promise<void>,
  compiler = true,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-typespec-'));
  try {
    // An empty `node_modules` also keeps Bun from installing a missing package on resolve.
    await mkdir(join(root, 'node_modules'));
    if (compiler) await symlink(installed, join(root, 'node_modules/@typespec'));
    await writeFile(join(root, 'main.tsp'), `${header}${operations}`);
    await writeFile(join(root, 'kind.tsp'), 'enum Kind { kena, custom }\n');
    await writeFile(join(root, 'common.yaml'), 'Id:\n  type: string\n');
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const listKinds = `
@useRef("./common.yaml#/Id")
model Id {}

@route("/pets")
@get op list(@query kind?: Kind): { @body body: Id };
`;

const load = async (root: string) => {
  const context = { cwd: root, signal: new AbortController().signal };
  const source = { kind: 'typespec', entry: 'main.tsp' };
  return (await typespecSourceAdapter.discover(source, context)).contract;
};

it('imports the OpenAPI a TypeSpec file compiles to, without writing it', async () => {
  await withProject(listKinds, async (root) => {
    const before = await readdir(root);
    const contract = await load(root);
    expect(contract.operations).toMatchObject([
      {
        id: 'list',
        method: 'GET',
        path: '/pets',
        parameters: [{ name: 'kind', in: 'query' }],
      },
    ]);
    expect(contract.operations[0]?.parameters[0]).not.toHaveProperty('explode');
    expect(contract.sources.map((source) => source.id)).toEqual([
      'root0/common.yaml',
      'root0/main.tsp',
    ]);
    expect(await readdir(root)).toEqual(before);
  });
});

it('refuses a .tsp file in importOpenApi and names the TypeSpec source', async () => {
  await withProject(listKinds, async (root) => {
    await expect(importOpenApi(join(root, 'main.tsp'), { roots: [root] })).rejects.toThrow(
      "use a TypeSpec source, { kind: 'typespec', entry }",
    );
  });
});

it('reports the compiler diagnostics of a file that does not compile', async () => {
  await withProject('model Broken { value: Missing }', async (root) => {
    await expect(load(root)).rejects.toThrow(/TypeSpec compilation failed[\s\S]*invalid-ref/);
  });
});

it('rejects a query array that TypeSpec serializes as a comma-separated list', async () => {
  await withProject('@get op list(@query tag?: string[]): void;', async (root) => {
    await expect(load(root)).rejects.toThrow('explode false is supported only for scalars');
  });
});

it('asks for the compiler when the project does not have it', async () => {
  await withProject(
    listKinds,
    async (root) => {
      await expect(load(root)).rejects.toThrow('needs @typespec/compiler');
    },
    false,
  );
});

it('reports the contract stale when an imported TypeSpec file changes', async () => {
  await withProject(listKinds, async (cwd) => {
    const options = {
      cwd,
      name: 'api',
      source: { kind: 'typespec', entry: 'main.tsp' },
      registry: new Map([['typespec', typespecSourceAdapter]]),
      signal: new AbortController().signal,
    };
    await prepareBinding({ ...options, write: true });
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);
    await writeFile(join(cwd, 'kind.tsp'), 'enum Kind { kena, custom, guest }\n');
    expect(await prepareBinding({ ...options, write: false })).toEqual([
      '.tinfra/contracts/api.d.mts',
      '.tinfra/contracts/api.mjs',
    ]);
  });
});

it('generates and checks a binding that declares a typespec source', async () => {
  await withProject(listKinds, async (cwd) => {
    await writeFile(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
export default tinfra.bind('pets', external({ url: 'http://pets' }), { source: { kind: 'typespec', entry: 'main.tsp' } });\n`,
    );
    await generateProjects({ cwd });
    expect(await readFile(join(cwd, '.tinfra/contracts/pets.mjs'), 'utf8')).toContain('/pets');
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'pets', stale: [] },
      { project: 'project view', stale: [] },
    ]);
  });
});

it('covers the modules and installed packages the entry imports with one contract', async () => {
  await withProject('', async (cwd) => {
    await mkdir(join(cwd, 'node_modules/pet-models'));
    await writeFile(
      join(cwd, 'node_modules/pet-models/package.json'),
      JSON.stringify({
        name: 'pet-models',
        exports: { '.': { typespec: './main.tsp' } },
      }),
    );
    await writeFile(
      join(cwd, 'node_modules/pet-models/main.tsp'),
      'model Owner { name: string }\n',
    );
    await writeFile(
      join(cwd, 'main.tsp'),
      `import "pet-models";\n${header}@route("/owners") @get op owner(): Owner;\n`,
    );
    const { contract } = await typespecSourceAdapter.discover(
      { kind: 'typespec', entry: 'main.tsp' },
      { cwd, signal: new AbortController().signal },
    );
    expect(contract).toMatchObject({
      operations: [{ id: 'owner', path: '/owners' }],
    });
    expect(JSON.stringify(contract)).toContain('"name"');
  });
});

it('names the typespec kind for a .tsp file in an openapi source, and needs a .tsp entry', async () => {
  const context = { cwd: '/', signal: new AbortController().signal };
  expect(() =>
    openApiSourceAdapter.discover({ kind: 'openapi', files: ['main.tsp'] }, context),
  ).toThrow("use { kind: 'typespec', entry: 'main.tsp' }");
  expect(() =>
    typespecSourceAdapter.discover({ kind: 'typespec', entry: 'openapi.yaml' }, context),
  ).toThrow('needs a .tsp entry');
});

// A library that records the compiler's process and never finishes loading.
async function hangCompiler(root: string): Promise<void> {
  await writeFile(
    join(root, 'hang.mjs'),
    `import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./pid', import.meta.url), String(process.pid));
await new Promise((done) => setTimeout(done, 600_000));
`,
  );
  await writeFile(join(root, 'kind.tsp'), 'import "./hang.mjs";\nenum Kind { kena }\n');
}

async function compilerProcess(root: string): Promise<number> {
  for (;;) {
    const pid = Number(await readFile(join(root, 'pid'), 'utf8').catch(() => ''));
    if (pid) return pid;
    await delay(20);
  }
}

it('kills the compiler when generation is aborted', async () => {
  await withProject(listKinds, async (cwd) => {
    await hangCompiler(cwd);
    const controller = new AbortController();
    const source = { kind: 'typespec', entry: 'main.tsp' };
    const generation = prepareBinding({
      cwd,
      name: 'api',
      source,
      registry: new Map([['typespec', typespecSourceAdapter]]),
      signal: controller.signal,
      write: true,
    });
    const rejected = expect(generation).rejects.toThrow('stopped by the caller');
    const pid = await compilerProcess(cwd);
    controller.abort(new Error('stopped by the caller'));
    await rejected;
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
  });
});

// The limit itself is not waited for: what the compiler was started with is read instead.
it('gives the compiler 60 seconds unless told otherwise', async () => {
  await withProject(listKinds, async (root) => {
    const spawned = vi.spyOn(processes, 'spawn');
    try {
      await load(root);
      expect(spawned.mock.calls.at(-1)?.[2]).toMatchObject({
        timeout: 60_000,
        killSignal: 'SIGKILL',
      });
    } finally {
      spawned.mockRestore();
    }
  });
});

it('kills a compiler that exceeds its time limit', async () => {
  await withProject(listKinds, async (root) => {
    await hangCompiler(root);
    await expect(compileDocument(join(root, 'main.tsp'), undefined, 2000)).rejects.toThrow(
      'TypeSpec compilation timed out after 2000 ms',
    );
    const pid = await compilerProcess(root);
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
  });
});
