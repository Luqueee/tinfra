import { expect, it } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { compile } from '../../src/components';
import { inTemporary, writeComponent } from './fixture';

const emit = (expression: string) => `await Bun.write('build/engine.txt', String(${expression}));`;
const output = (directory: string) => Bun.file(join(directory, 'build/engine.txt')).text();

it('replaces the output with what a reproducible recipe builds, seeing only its sources', () =>
  inTemporary(async (directory) => {
    await writeComponent(
      directory,
      emit("(await Bun.file('source.txt').text()) + process.env.MODE"),
      {
        env: { MODE: 'release' },
      },
    );
    await Bun.write(join(directory, 'source.txt'), 'engine ');
    await Bun.write(join(directory, 'build/stale.txt'), 'old');
    await compile(directory);
    expect(await output(directory)).toBe('engine release');
    expect(await readdir(join(directory, 'build'))).toEqual(['engine.txt']);
    expect((await readdir(directory)).toSorted()).toEqual(
      ['build', 'compile.js', 'recipe.json', 'source.txt'].toSorted(),
    );
  }));

it('does nothing without a recipe', () =>
  inTemporary(async (directory) => {
    await Bun.write(join(directory, 'build/engine.txt'), 'committed');
    await compile(directory);
    expect(await output(directory)).toBe('committed');
  }));

it.each(['process.cwd()', 'Bun.nanoseconds()'])(
  'rejects an output that holds %s, naming the file',
  (leak) =>
    inTemporary(async (directory) => {
      await writeComponent(directory, emit(leak));
      await expect(compile(directory)).rejects.toThrow(
        'not reproducible: "build/engine.txt" differs between two builds',
      );
    }),
);

it('keeps the environment of the caller away from the steps', () =>
  inTemporary(async (directory) => {
    await writeComponent(directory, emit('process.env.TINFRA_TEST_SECRET'));
    process.env.TINFRA_TEST_SECRET = 'hidden';
    try {
      await compile(directory);
    } finally {
      delete process.env.TINFRA_TEST_SECRET;
    }
    expect(await output(directory)).toBe('undefined');
  }));

it('names the command, the wanted and the found version of a wrong toolchain', () =>
  inTemporary(async (directory) => {
    // A prefix of the version is not the version.
    const prints = Bun.version.slice(0, -1);
    await writeComponent(directory, emit('1'), {
      toolchain: [{ run: [process.execPath, '--version'], prints }],
    });
    await expect(compile(directory)).rejects.toThrow(
      `"${process.execPath} --version" printed "${Bun.version}", the recipe wants ${prints}`,
    );
  }));

it('leaves the previous output when a step fails', () =>
  inTemporary(async (directory) => {
    await writeComponent(directory, `${emit("'partial'")} process.exit(3);`);
    await Bun.write(join(directory, 'build/engine.txt'), 'previous');
    await expect(compile(directory)).rejects.toThrow('it ended with exit code 3');
    expect(await output(directory)).toBe('previous');
  }));

it('rejects a recipe with unknown keys or an output outside the component', () =>
  inTemporary(async (directory) => {
    await writeComponent(directory, '', { shell: true });
    await expect(compile(directory)).rejects.toThrow('Invalid');
    await writeComponent(directory, '', { output: '../build' });
    await expect(compile(directory)).rejects.toThrow('plain relative directory');
  }));

it('kills what a step started when the build is cancelled', () =>
  inTemporary(async (directory) => {
    const cancel = new AbortController();
    const gone = Promise.withResolvers<void>();
    const server = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: {
        open: () => cancel.abort(),
        close: () => gone.resolve(),
        data: () => {},
      },
    });
    const grandchild = `await Bun.connect({ hostname: '127.0.0.1', port: ${server.port}, socket: { data() {} } });`;
    try {
      await writeComponent(
        directory,
        `Bun.spawn([process.execPath, '-e', ${JSON.stringify(grandchild)}]); await new Promise(() => {});`,
      );
      await expect(compile(directory, cancel.signal)).rejects.toThrow();
      // Only its death closes the connection.
      await gone.promise;
    } finally {
      server.stop(true);
    }
  }));
