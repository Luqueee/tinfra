import { link, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  components,
  localFiles,
  type ComponentDeclaration,
  type ComponentSource,
} from '../../../src/infrastructure/components';
import { build, lock } from '../../../src/infrastructure/components/author';
import { limits } from '../../../src/infrastructure/components/format/paths';
import { component, output, project, sources, text, write } from './fixture';

async function built() {
  const cwd = await project();
  const options = { cwd, components: [component()] };
  await components.lock(options);
  await components.build(options);
  return { cwd, options };
}

const code = (value: string, file?: string): unknown =>
  expect.objectContaining({ code: value, ...(file === undefined ? {} : { file }) });

function streaming(chunk: () => Uint8Array | undefined, seen: { cancelled: boolean }) {
  return {
    fetch: async () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = chunk();
          if (next) controller.enqueue(next);
          else controller.close();
        },
        cancel() {
          seen.cancelled = true;
        },
      }),
  } satisfies ComponentSource;
}

describe('component declarations', () => {
  const invalid: [string, Partial<ComponentDeclaration>, string][] = [
    ['traversal', { files: ['LICENSE', '../x'] }, 'declaration_invalid'],
    ['case collision', { files: ['LICENSE', 'license'] }, 'declaration_invalid'],
    ['directory case collision', { files: ['LICENSE', 'A/x', 'a/y'] }, 'declaration_invalid'],
    ['reserved name', { files: ['LICENSE', 'lib/CON.js'] }, 'declaration_invalid'],
    ['prefix clash', { files: ['LICENSE', 'a', 'a/b'] }, 'declaration_invalid'],
    [
      'URL artifact',
      { files: [{ path: 'LICENSE', from: 'https://u:p@h/x' }] },
      'declaration_invalid',
    ],
    ['range version', { version: '^1.0.0' }, 'declaration_invalid'],
    ['no license', { license: '' }, 'license_missing'],
    ['no notice', { notices: [] }, 'license_missing'],
    ['unlisted notice', { notices: ['NOTICE'] }, 'license_missing'],
  ];

  it.each(invalid)('rejects %s', async (_, manifest, expected) => {
    const cwd = await project();
    await expect(components.lock({ cwd, components: [component(manifest)] })).rejects.toEqual(
      code(expected),
    );
    expect(await readdir(cwd)).not.toContain('components.lock');
  });
});

describe('component lock', () => {
  it('is required, and drift fails without changing it', async () => {
    const cwd = await project();
    const options = { cwd, components: [component()] };
    await expect(components.build(options)).rejects.toEqual(code('lock_missing'));
    await components.lock(options);
    const before = await text(join(cwd, 'components.lock'));
    const declared = { cwd, components: [component({ target: 'linux-x64' })] };
    await expect(components.build(declared)).rejects.toEqual(code('lock_drift'));
    await write(cwd, { 'lib/b.js': 'export const b = 2; // longer than before, and different\n' });
    await expect(components.build(options)).rejects.toEqual(code('lock_drift', 'lib/b.js'));
    expect(await text(join(cwd, 'components.lock'))).toBe(before);
  });

  it('rejects an unknown version', async () => {
    const cwd = await project({ ...sources, 'components.lock': '{"version":2,"components":{}}' });
    await expect(components.lock({ cwd, components: [component()] })).rejects.toEqual(
      code('lock_invalid'),
    );
  });
});

describe('component imports', () => {
  it.each([
    ["import 'left-pad';", 'left-pad'],
    ["export * from 'ws';", 'ws'],
    ["await import('lodash');", 'lodash'],
    ["require('https://user:pass@host/x?token=1');", 'https://host/x'],
    ["import './missing.js';", './missing.js'],
    ["import 'bun:sqlite';", 'bun:sqlite'],
    ['await import(globalThis.name);', 'Non-literal'],
  ])('rejects %s', async (source, named) => {
    const cwd = await project({ ...sources, 'index.js': source });
    const options = { cwd, components: [component()] };
    await components.lock(options);
    const failure = components.build(options);
    await expect(failure).rejects.toEqual(code('import_undeclared', 'index.js'));
    await expect(failure).rejects.toThrow(named);
    expect(await readdir(output(cwd))).toEqual(['.gitignore']);
  });
});

describe('component output', () => {
  it.each<[string, (directory: string) => Promise<unknown>]>([
    ['tampered', (at) => writeFile(join(at, 'files/LICENSE'), 'MIT texT\n')],
    ['missing', (at) => rm(join(at, 'files/lib/b.js'))],
    ['extra', (at) => writeFile(join(at, 'files/extra'), '')],
    ['extra directory', (at) => mkdir(join(at, 'files/empty'))],
    [
      'symlinked',
      async (at) => {
        await rm(join(at, 'files/LICENSE'));
        await symlink(join(at, '../../../LICENSE'), join(at, 'files/LICENSE'));
      },
    ],
    ['hard linked', (at) => link(join(at, 'files/LICENSE'), join(at, '../copy'))],
  ])('fails verification when %s', async (_, damage) => {
    const { cwd, options } = await built();
    await damage(output(cwd, 'demo'));
    await expect(components.verify(options)).rejects.toEqual(code('file_mismatch'));
    await expect(components.pack(options)).rejects.toEqual(code('file_mismatch'));
  });

  it('rejects unknown manifest versions and excess properties', async () => {
    const { cwd, options } = await built();
    const path = output(cwd, 'demo', 'manifest.json');
    const original = await text(path);
    for (const change of [{ version: 2 }, { extra: true }]) {
      await writeFile(path, JSON.stringify(Object.assign({}, JSON.parse(original), change)));
      await expect(components.verify(options)).rejects.toEqual(code('manifest_invalid'));
    }
  });

  it('never replaces a directory it did not build', async () => {
    const { cwd, options } = await built();
    await rm(output(cwd, 'demo', 'manifest.json'));
    await expect(components.build(options)).rejects.toEqual(code('file_mismatch'));
    expect(await readdir(output(cwd, 'demo'))).toEqual(['files']);
  });
});

describe('component sources', () => {
  it('rejects artifacts that leave the root through a link', async () => {
    const outside = await project({ secret: 'x' });
    const cwd = await project();
    await symlink(join(outside, 'secret'), join(cwd, 'leak'));
    const source = localFiles();
    const context = { cwd, signal: new AbortController().signal };
    for (const name of ['leak', '../x', '/etc/hostname', 'lib', 'absent'])
      await expect(source.fetch({ name }, context)).rejects.toEqual(code('input_failed', name));
  });

  it('keeps the previous build and leaves no partial output on failure or abort', async () => {
    const { cwd, options } = await built();
    const before = await text(output(cwd, 'demo', 'manifest.json'));
    const failing: ComponentSource = {
      fetch: () => Promise.reject(new Error('token=hunter2')),
    };
    const failed = components.build({ cwd, components: [component({}, failing)] });
    await expect(failed).rejects.toEqual(code('input_failed'));
    await expect(failed).rejects.not.toThrow('hunter2');
    const controller = new AbortController();
    const reason = new Error('stop');
    const hanging: ComponentSource = {
      async fetch() {
        controller.abort(reason);
        return new ReadableStream<Uint8Array>();
      },
    };
    const aborted = components.build({
      ...options,
      components: [component({}, hanging)],
      signal: controller.signal,
    });
    await expect(aborted).rejects.toBe(reason);
    expect(await text(output(cwd, 'demo', 'manifest.json'))).toBe(before);
    expect((await readdir(output(cwd))).toSorted()).toEqual(['.gitignore', 'demo']);
  });

  it('stops an unbounded stream at the limit', async () => {
    const cwd = await project();
    const seen = { cancelled: false };
    const source = streaming(() => new Uint8Array(1024), seen);
    const options = { cwd, components: [component({}, source)] };
    await expect(lock(options, { ...limits, fileBytes: 4096 })).rejects.toEqual(
      code('limit_exceeded'),
    );
    expect(seen.cancelled).toBe(true);
    await expect(lock(options, { ...limits, totalBytes: 4096 })).rejects.toEqual(
      code('limit_exceeded'),
    );
  });

  it('cancels a stream that outgrows the lock during build', async () => {
    const cwd = await project();
    await components.lock({ cwd, components: [component()] });
    const seen = { cancelled: false };
    const source = streaming(() => new Uint8Array(1024), seen);
    await expect(build({ cwd, components: [component({}, source)] })).rejects.toEqual(
      code('lock_drift'),
    );
    expect(seen.cancelled).toBe(true);
  });
});
