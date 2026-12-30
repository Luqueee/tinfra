import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { project } from './fixture';

const entry = fileURLToPath(new URL('../../../src/runtime/index.ts', import.meta.url));

describe('the public entry', () => {
  it('declares a component without doing I/O or loading the author code', async () => {
    const cwd = await project({});
    const script = `
      const { defineComponent, componentSources } = await import(${JSON.stringify(entry)});
      defineComponent({ id: 'a', source: componentSources.local('nowhere'), manifest: {
        version: '1.0.0', license: 'MIT', notices: ['L'], files: ['L'] } });
      const loaded = Object.keys(require.cache).filter((path) => path.includes('/components/author/'));
      console.log(loaded.length);
    `;
    const { stdout } = await promisify(execFile)(process.execPath, ['-e', script], { cwd });
    expect(stdout.trim()).toBe('0');
    expect(await readdir(cwd)).toEqual([]);
  });
});
