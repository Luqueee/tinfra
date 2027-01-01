import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { generateClient, writeArtifacts } from '../../../../../src/artifacts';
import { expressSourceImporter } from '../../../../../src/sources/ts';

const fixtures = fileURLToPath(new URL('../../fixtures/express/', import.meta.url));
const root = fileURLToPath(new URL('../../../../../../../', import.meta.url));
const workspace = join(root, 'packages/tinfra');
const operation = { id: 'validateEmail', path: '/api/users/validate' };

function copyFixtures(directory: string, files: readonly string[]): void {
  for (const file of files) copyFileSync(join(fixtures, `${file}.txt`), join(directory, file));
}

async function importContract(directory: string) {
  const { contract } = await expressSourceImporter.load({
    root: directory,
    entry: 'app.mjs',
    operation,
  });
  return contract;
}

function generatedOperation(directory: string): string {
  const operationPath = readdirSync(directory, { recursive: true, encoding: 'utf8' }).find((file) =>
    file.endsWith('/validateEmail.ts'),
  );
  if (!operationPath) throw new Error('No generated Express operation');
  return operationPath;
}

function checkTypes(directory: string, operationPath: string): void {
  const path = join(directory, 'consumer-types.ts');
  writeFileSync(
    path,
    `
import { createClient } from './${operationPath.slice(0, -3)}';
const client = createClient({ baseUrl: 'http://localhost:3000' });
async function readEmail(): Promise<string> {
  const response = await client.validateEmail.call({ body: { email: 'alex@example.com' } });
  return response.email;
}
void readEmail;
type Assert<T extends true> = T;
type Input = Parameters<typeof client.validateEmail.call>[0];
type RejectNumber = Assert<{ body: { email: 123 } } extends Input ? false : true>;
type RequireEmail = Assert<{ body: {} } extends Input ? false : true>;
`,
  );
  execFileSync(
    join(root, 'node_modules/.bin/tsc'),
    [
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--target',
      'esnext',
      path,
    ],
    { stdio: 'inherit' },
  );
}

it('generates and runs a typed client against a mounted Express router', async () => {
  const directory = mkdtempSync(join(workspace, '.express-client-'));
  try {
    copyFixtures(directory, ['app.mjs', 'users.mjs', 'validate-email.mjs', 'consumer.mjs']);
    const contract = await importContract(directory);
    expect(contract.operations[0]?.responses.map(({ status }) => status)).toEqual([400, 200]);
    await writeArtifacts(await generateClient(contract), directory);
    const operationPath = generatedOperation(directory);
    checkTypes(directory, operationPath);
    const client = join(directory, 'client.mjs');
    execFileSync('bun', [
      'build',
      join(directory, operationPath),
      '--target=node',
      '--packages=external',
      '--outfile',
      client,
    ]);
    execFileSync(process.execPath, [join(directory, 'consumer.mjs'), client], {
      stdio: 'inherit',
      timeout: 5000,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 15_000);

it.each([
  ['removed guard', `return res.status(200).json({ email });`],
  [
    'non-proving guard',
    `if (typeof email !== 'string' && email === '') return res.status(400).json({ error: 'invalid_email' });
return res.status(200).json({ email });`,
  ],
])('rejects request bodies without sufficient evidence (%s)', async (_name, body) => {
  const directory = mkdtempSync(join(workspace, '.express-source-'));
  try {
    copyFixtures(directory, ['app.mjs', 'users.mjs']);
    writeFileSync(
      join(directory, 'validate-email.mjs'),
      `export function validateEmail(req, res) {
      const email = req.body?.email;
      ${body}
    }`,
    );
    const pending = importContract(directory);
    await expect(pending).rejects.toMatchObject({ code: 'body_schema_unknown' });
    await expect(pending).rejects.toThrow(/validate-email\.mjs:\d+:\d+:/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each([
  ['request object', 'await send(req);'],
  ['response object', 'await send(res);'],
  ['unproven value', 'await send(other);'],
  ['assignment', 'email = await send(email);'],
  ['member call', 'await sender.send(email);'],
])('rejects unsafe business calls (%s)', async (_name, call) => {
  const directory = mkdtempSync(join(workspace, '.express-source-'));
  try {
    copyFixtures(directory, ['app.mjs', 'users.mjs']);
    writeFileSync(join(directory, 'sender.mjs'), 'export async function send(value) {}');
    writeFileSync(
      join(directory, 'validate-email.mjs'),
      `import { send } from './sender.mjs';
export async function validateEmail(req, res) {
  const email = req.body?.email;
  if (typeof email !== 'string') return res.status(400).json({ error: 'invalid' });
  ${call}
  return res.status(200).json({ email });
}`,
    );
    await expect(importContract(directory)).rejects.toMatchObject({ code: 'unsupported_handler' });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('accepts an awaited imported business call with a proven scalar binding', async () => {
  const directory = mkdtempSync(join(workspace, '.express-source-'));
  try {
    copyFixtures(directory, ['app.mjs', 'users.mjs']);
    writeFileSync(join(directory, 'sender.mjs'), 'export async function send(value) {}');
    writeFileSync(
      join(directory, 'validate-email.mjs'),
      `import { send } from './sender.mjs';
export async function validateEmail(req, res) {
  const email = req.body?.email;
  if (typeof email !== 'string') return res.status(400).json({ error: 'invalid' });
  await send(email);
  return res.status(200).json({ email });
}`,
    );
    const contract = await importContract(directory);
    expect(contract.operations[0]?.responses.map(({ status }) => status)).toEqual([400, 200]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each([
  [
    'commonjs expression',
    `const express = require('express');`,
    `(req, res) => res.json({ status: 'minted', timestamp: Date.now() })`,
    undefined,
  ],
  [
    'implicit block status',
    `import express from 'express';`,
    `(req, res) => { return res.json({ status: 'ok' }); }`,
    undefined,
  ],
  [
    'shadowed require',
    `const require = () => () => ({}); const express = require('express');`,
    `(req, res) => res.json({ status: 'ok' })`,
    'unresolved_app',
  ],
  [
    'mutable require binding',
    `let express = require('express');`,
    `(req, res) => res.json({ status: 'ok' })`,
    'unresolved_app',
  ],
  [
    'shadowed Date',
    `import express from 'express'; const Date = { now: () => 'wrong' };`,
    `(req, res) => res.json({ timestamp: Date.now() })`,
    'response_schema_unknown',
  ],
  [
    'arbitrary call',
    `import express from 'express'; const clock = () => 1;`,
    `(req, res) => res.json({ timestamp: clock() })`,
    'response_schema_unknown',
  ],
  [
    'implicit early rejection',
    `import express from 'express';`,
    `(req, res) => { const name = req.body.name; if (typeof name !== 'string') return res.json({ error: 'invalid' }); return res.status(200).json({ name }); }`,
    'unsupported_handler',
  ],
])('analyzes or rejects %s without guessing', async (_name, imports, handler, error) => {
  const directory = mkdtempSync(join(workspace, '.express-source-'));
  try {
    writeFileSync(
      join(directory, 'app.mjs'),
      `${imports}\nconst app = express();\napp.use(express.json());\napp.post('/api/users/validate', ${handler});`,
    );
    const pending = importContract(directory);
    if (error) await expect(pending).rejects.toMatchObject({ code: error });
    else {
      const contract = await pending;
      expect(contract.operations[0]?.responses.map(({ status }) => status)).toEqual([200]);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
