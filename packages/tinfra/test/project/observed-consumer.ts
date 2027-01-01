import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { web } from 'tinfra/protocols';
import type { WebClient } from 'tinfra/protocols';
import type { WebDriver } from 'tinfra/adapters';

type ObservedModel = {
  readonly 'page-root': {
    readonly elements: {
      readonly 'element-button-greet': {
        readonly locator: { readonly by: 'role'; readonly role: 'button' };
      };
    };
  };
};

const close = async () => {};
const unexpected = (what: string) => async () => {
  throw new Error(`Unexpected ${what}`);
};

function locator(calls: unknown[]) {
  return {
    click: async () => void calls.push('click'),
    fill: unexpected('fill'),
    text: unexpected('text'),
    waitFor: unexpected('wait'),
  };
}

function tab(calls: unknown[]) {
  return {
    native: null,
    goto: async (url: string) => void calls.push(url),
    url: () => 'http://localhost:43993/',
    enumerate: unexpected('enumeration'),
    locate: (target: unknown) => {
      calls.push(target);
      return locator(calls);
    },
  };
}

/** A browser that records what a saved model makes it do. */
function recording(calls: unknown[], launched: () => void): WebDriver {
  const bodyCapabilities = { request: false, response: false };
  const disposable = { close, [Symbol.asyncDispose]: close };
  const newContext = async () => ({
    ...disposable,
    events: (async function* () {})(),
    newPage: async () => tab(calls),
  });
  return {
    name: 'fixture',
    bodyCapabilities,
    async launch() {
      launched();
      return { ...disposable, bodyCapabilities, newContext };
    },
  };
}

/** A saved file that no longer matches its manifest is refused before any browser starts. */
async function assertTampering(cwd: string, open: () => Promise<void>) {
  const evidence = join(cwd, '.tinfra/observedFixture/discovery.json');
  const originalEvidence = readFileSync(evidence, 'utf8');
  writeFileSync(evidence, `${originalEvidence} `);
  await expect(open()).rejects.toThrow('stale');
  const manifestPath = join(cwd, '.tinfra/observedFixture/tinfra-manifest.json');
  const originalManifest = readFileSync(manifestPath, 'utf8');
  const changedEvidence = originalEvidence.replace('"protocol": "web"', '"protocol": "changed"');
  const manifest: unknown = JSON.parse(originalManifest);
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('files' in manifest) ||
    typeof manifest.files !== 'object' ||
    manifest.files === null
  )
    throw new Error('Invalid manifest');
  Object.assign(manifest.files, {
    'discovery.json': createHash('sha256').update(changedEvidence).digest('hex'),
  });
  writeFileSync(evidence, changedEvidence);
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await expect(open()).rejects.toThrow('stale');
  writeFileSync(evidence, originalEvidence);
  writeFileSync(manifestPath, originalManifest);
}

export async function assertConsumer(cwd: string, signal: AbortSignal) {
  let launches = 0;
  const calls: unknown[] = [];
  const factory = web.bind(
    recording(calls, () => {
      launches++;
    }),
  );
  const opening = { binding: 'observedFixture', signal, outputRoot: '.tinfra', outputProject: cwd };
  const open = async () => {
    await using client = await factory({ url: 'http://localhost:43993' }, opening);
    if (!modeled<WebClient<unknown, ObservedModel>>(client)) throw new Error('not a web client');
    const page = await client.open('page-root');
    await page.ui['element-button-greet'].click();
  };
  await open();
  expect(calls).toEqual([
    'http://localhost:43993/',
    { by: 'role', role: 'button', name: 'Greet', exact: true },
    'click',
  ]);
  await assertTampering(cwd, open);
  expect(launches).toBe(1);
}

/** The types a project view gives a client; the value is the same. */
function modeled<Typed extends object>(client: object | Typed): client is Typed {
  return 'open' in client;
}
