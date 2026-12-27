import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const consumer = createRequire(import.meta.url);
const tinfraEntry = import.meta.resolve('tinfra');
const tinfra = createRequire(tinfraEntry);
const sdks = [
  '@apidevtools/swagger-parser',
  '@balena/dockerignore',
  '@bufbuild/protoc-gen-es/package.json',
  '@openclaw/fs-safe',
  '@puppeteer/browsers',
  'dockerode',
  'ioredis',
  'json-schema-to-typescript',
  'mysql2',
  'pg',
  'playwright-core',
  'puppeteer-core',
  'testcontainers',
  'typescript',
  'vite',
  'yaml',
];
for (const sdk of sdks)
  assert.ok(import.meta.resolve(sdk, tinfraEntry), `Tinfra cannot resolve ${sdk}`);
for (const name of ['@tinfra/cli', '@tinfra/kit', 'vitest']) {
  assert.throws(
    () => import.meta.resolve(name, tinfraEntry),
    { code: 'ERR_MODULE_NOT_FOUND' },
    `${name} unexpectedly installed`,
  );
}
await import('tinfra');
if (process.argv.includes('--conflicting-tooling')) {
  assert.equal(consumer('vite/package.json').version, '7.3.1');
  assert.equal(consumer('typescript/package.json').version, '5.9.3');
  assert.equal(tinfra('vite/package.json').version, '8.4.1');
  assert.equal(tinfra('typescript/package.json').version, '6.0.3');
}
console.log(
  `Resolved ${sdks.length} Tinfra SDKs${process.argv.includes('--conflicting-tooling') ? ' with conflicting project tooling' : ''}`,
);
