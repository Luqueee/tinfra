import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Schema } from 'effect';
import { afterEach, beforeEach, expect } from 'vitest';
import {
  components,
  localFiles,
  type Component,
  type ComponentEvent,
  type ComponentSource,
} from '../../../../src/infrastructure/components';
import { component, output, project, sources } from '../fixture';

export { component, output, project, sources };

export let store = '';

function unset() {}

/** `Promise.withResolvers`, which the configured `lib` does not declare. */
export function deferred() {
  let resolve = unset;
  const promise = new Promise<void>((settle) => {
    resolve = () => settle();
  });
  return { promise, resolve };
}
const variables = ['TINFRA_CACHE_DIR', 'TINFRA_OFFLINE'] as const;
let saved: (string | undefined)[] = [];

/** A fresh store per test; every test file calls it, since this module runs only once. */
export function useStore() {
  beforeEach(async () => {
    saved = variables.map((name) => process.env[name]);
    store = await mkdtemp(join(tmpdir(), 'tinfra-store-'));
    process.env['TINFRA_CACHE_DIR'] = store;
    delete process.env['TINFRA_OFFLINE'];
  });

  afterEach(async () => {
    for (const [index, name] of variables.entries()) {
      const value = saved[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(store, { recursive: true, force: true });
  });
}

export const inStore = (...path: string[]) => join(store, 'components', 'v1', ...path);

/** A project with a lock for `manifest`, plus a source that records what it is asked for. */
export async function locked(
  manifest: Parameters<typeof component>[0] = {},
  files: Record<string, string> = sources,
) {
  const cwd = await project(files);
  await components.lock({ cwd, components: [component(manifest)] });
  const fetched: string[] = [];
  const counting = counted(localFiles(), fetched);
  return { cwd, fetched, counting, demo: component(manifest, counting) };
}

export function counted(source: ComponentSource, fetched: string[]): ComponentSource {
  return {
    fetch: (artifact, context) => {
      fetched.push(artifact.name);
      return source.fetch(artifact, context);
    },
  };
}

export const offlineSource: ComponentSource = {
  fetch: async () => Promise.reject(new Error('the network was used')),
};

const decodeDescriptor = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      version: Schema.Number,
      manifest: Schema.ObjectKeyword,
      archive: Schema.Struct({ file: Schema.String, size: Schema.Number, sha256: Schema.String }),
    }),
  ),
);

/** Builds and packs `demo`, returning the descriptor component served from the output. */
export async function packed(): Promise<{ cwd: string; demo: Component; fetched: string[] }> {
  const { cwd } = await locked();
  const options = { cwd, components: [component()] };
  await components.build(options);
  const [result] = await components.pack(options);
  if (!result) throw new Error('nothing packed');
  const descriptor = decodeDescriptor(await readFile(result.descriptor, 'utf8'));
  const fetched: string[] = [];
  const source = counted(localFiles(output(cwd)), fetched);
  return { cwd, fetched, demo: { id: 'demo', source, manifest: descriptor } };
}

/** A source whose stream delivers one chunk and then only ends when the fetch is aborted. */
export function stalled(started: () => void, state = { aborted: false }): ComponentSource {
  return {
    fetch: async (_, { signal }) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          signal.addEventListener('abort', () => {
            state.aborted = true;
            controller.error(signal.reason);
          });
          controller.enqueue(new Uint8Array(1));
          started();
        },
      }),
  };
}

export const types = (events: readonly ComponentEvent[]) => events.map((event) => event.type);

export const overwrite = (directory: string, content = 'tampered\n') =>
  writeFile(join(directory, 'files', 'lib', 'b.js'), content);

export const code = (value: string, extra: object = {}): unknown =>
  expect.objectContaining({ code: value, ...extra });
