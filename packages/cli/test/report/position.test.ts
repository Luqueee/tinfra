import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const bin = resolve(import.meta.dirname, '../../dist/commands/bin.js');
let root = '';

// The code of each file, and the line that the CLI prints below `Cannot load`.
const cases = {
  syntax: ['const a = 1;\n\nconst b = { a a };\n', 'Error (PARSE_ERROR) at tinfra.config.ts:3:15'],
  package: [
    "import x from 'no-such-package';\nexport default x;\n",
    'Error (ERR_MODULE_NOT_FOUND)',
  ],
  file: [
    "const a = 1;\nimport x from './nope';\nexport default x;\n",
    'Error (UNRESOLVED_IMPORT) at tinfra.config.ts:2:15',
  ],
  export: [
    "const a = 1;\nimport { missing } from './dep';\nexport default missing;\n",
    'Error (MISSING_EXPORT) at tinfra.config.ts:2:10',
  ],
  reference: [
    'interface A { x: number }\nconst a: A = { x: 1 };\nexport default nothing(a);\n',
    'ReferenceError at tinfra.config.ts:3:16',
  ],
  throw: [
    "type T = string;\nconst s: T = 'hunter2';\n  throw new Error('password ' + s);\n",
    'Error at tinfra.config.ts:3:9',
  ],
  first: ["throw new Error('hunter2');\n", 'Error at tinfra.config.ts:1'],
  shebang: ["#!/usr/bin/env node\nthrow new Error('hunter2');\n", 'Error at tinfra.config.ts:2'],
  imported: ["import { boom } from './dep';\nexport default boom();\n", 'Error at dep.ts:3:39'],
} as const;

const dep = "type T = string;\n\nexport function boom(): never { throw new Error('hunter2'); }\n";

beforeAll(async () => {
  root = await mkdtemp(resolve('packages/cli/.tinfra-position-'));
  for (const [name, [code]] of Object.entries(cases)) {
    await mkdir(join(root, name));
    await writeFile(join(root, name, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, name, 'dep.ts'), dep);
    await writeFile(join(root, name, 'tinfra.config.ts'), code);
  }
});
afterAll(() => rm(root, { recursive: true, force: true }));

it.each(Object.entries(cases))(
  'says where the configuration fails, and nothing of what it says: %s',
  (name, [, line]) => {
    // Not `process.execPath`: under Bun the positions of what the file throws stay unknown.
    const result = spawnSync('node', [bin, 'generate'], {
      cwd: join(root, name),
      encoding: 'utf8',
    });
    expect(result.stderr).toContain(`\n  caused by: ${line}\n`);
    expect(`${result.stdout}${result.stderr}`).not.toMatch(/hunter2|password|const a/);
  },
  30_000,
);

it('says the position of a syntax error under Bun too', () => {
  const result = spawnSync('bun', [bin, 'generate'], {
    cwd: join(root, 'syntax'),
    encoding: 'utf8',
  });
  expect(result.stderr).toContain(`\n  caused by: ${cases.syntax[1]}\n`);
}, 30_000);
