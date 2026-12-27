import { existsSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { Effect } from 'effect';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { embedded } from '../../../../../src/infrastructure/embedded';
import { runWasmAnalyzer } from '../../../../../src/sources/go/helper/wasm/analyzer';
import { runWorker } from '../../../../../src/sources/go/helper/wasm/worker';
import {
  embeddedDirectory,
  removeDirectories,
} from '../../../../infrastructure/embedded/fixtures/directory';

// The smallest WebAssembly module: the stand-in runtime below never calls into it.
const emptyModule = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);

// A stand-in for `wasm_exec.js`; the operation id picks what the "Go program" does.
const runtime = `
globalThis.Go = class {
  importObject = {};
  async run() {
    const [, , behaviour, , file] = globalThis.tinfraRequest.args;
    if (behaviour === 'echo')
      globalThis.tinfraResponse = { stdout: JSON.stringify(globalThis.tinfraRequest) };
    if (behaviour === 'fail') globalThis.tinfraResponse = { error: 'route GET /x: not found\\n' };
    if (behaviour === 'crash') {
      console.log('printed');
      globalThis.fs.writeSync(2, Buffer.from('fatal error: out of memory\\n'));
      throw new Error('unreachable');
    }
    if (behaviour === 'paths') {
      const call = (name, path) =>
        new Promise((resolve) =>
          globalThis.fs[name](path, (error, value) => resolve(error ? error.path : value)),
        );
      globalThis.tinfraResponse = {
        stdout: JSON.stringify([
          await call('stat', '/C:/some dir'),
          await call('stat', '/C:'),
          await call('stat', 'relative'),
          await call('readlink', file),
          globalThis.process.cwd(),
          globalThis.path.resolve('/C:/a', 'b'),
        ]),
      };
    }
    if (behaviour === 'spin') {
      const pause = new Int32Array(new SharedArrayBuffer(4));
      for (;;) {
        globalThis.fs.appendFileSync(file, '.');
        Atomics.wait(pause, 0, 0, 5);
      }
    }
  }
};`;

let root: string;
let assets: ReturnType<typeof embedded>;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'tinfra wasm hôte ')));
  await writeFile(join(root, 'go.mod'), 'module example.test/app\n\ngo 1.25\n');
  await writeFile(join(root, 'main.go'), 'package main\n\nfunc main() {}\n');
  const directory = await embeddedDirectory({
    'go-discovery-wasm': ['wasm', emptyModule],
    'go-discovery-runtime': ['text', runtime],
    'go-discovery-worker': [
      'text',
      await readFile(new URL('../../../../../analyzer/wasm/worker.js', import.meta.url), 'utf8'),
    ],
  });
  assets = embedded(directory.url);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await removeDirectories();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const run = (
  behaviour: string,
  file = '/x',
  signal = new AbortController().signal,
  directory = root,
) =>
  runWasmAnalyzer(
    { framework: 'gin', root: directory, args: ['gin', directory, behaviour, 'GET', file] },
    signal,
    assets,
  );

// Real time: another thread or process writes the awaited files and signals nothing else. Captured
// here so that faking the clock leaves it running.
const realTimeout = setTimeout;
const pause = (milliseconds: number) =>
  new Promise((resolve) => realTimeout(resolve, milliseconds));
const until = async (condition: () => boolean) => {
  while (!condition()) await pause(5);
};

const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/**
 * Puts a `go` first on PATH whose `go list` runs until `release` appears beside the file where it
 * records its pid, and passes that file on.
 */
async function withStuckGo<T>(use: (pidFile: string) => Promise<T>): Promise<T> {
  const bin = join(root, 'bin');
  const pidFile = join(bin, 'pid');
  await mkdir(bin, { recursive: true });
  await rm(pidFile, { force: true });
  await rm(join(bin, 'release'), { force: true });
  await writeFile(
    join(bin, 'go'),
    `#!/bin/sh
if [ "$1" = env ]; then echo '{"GOARCH":"amd64","GOVERSION":"go1.27.4"}'; exit; fi
echo $$ > "$STUB_PID"
trap 'exit 130' INT
while [ ! -e "\${STUB_PID%/*}/release" ]; do sleep 0.01; done
echo '{"ImportPath":"example.test/slow"}'
`,
  );
  await chmod(join(bin, 'go'), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  process.env.STUB_PID = pidFile;
  try {
    return await use(pidFile);
  } finally {
    process.env.PATH = path;
    delete process.env.STUB_PID;
  }
}

const started = (pidFile: string) =>
  until(() => existsSync(pidFile)).then(async () => {
    let pid = 0;
    while (!pid) pid = Number(await readFile(pidFile, 'utf8'));
    return pid;
  });

describe('the WebAssembly analyzer host', () => {
  it('passes the command line and the toolchain facts to the analyzer', async () => {
    const request = await run('echo');
    expect(JSON.parse(request)).toHaveProperty('args', ['gin', root, 'echo', 'GET', '/x']);
    expect(request).toMatch(/"goarch":"\w+","goVersion":"go1\./);
    expect(request).toContain('example.test/app');
  });

  // Runs anywhere: the Windows paths asked for do not exist, and Node's errors name them.
  it('maps the virtual Windows paths of the analyzer to the ones Node takes', async () => {
    const link = join(root, 'junction');
    await symlink('\\\\?\\C:\\linked\\dir', link);
    const report = await Effect.runPromise(
      runWorker('gin', await assets.file('go-discovery-worker').text(), {
        module: await WebAssembly.compile(emptyModule),
        runtime,
        request: {
          args: ['gin', root, 'paths', 'GET', link],
          list: '',
          goarch: 'amd64',
          goVersion: 'go1.25',
          windows: true,
        },
      }),
    );
    expect(JSON.parse(report)).toEqual([
      'C:/some dir',
      'C:/',
      `${process.cwd()}/relative`,
      '/C:/linked/dir',
      process.cwd(),
      '/C:/a/b',
    ]);
  });

  it('reports the analyzer error without printing anything', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    const err = vi.spyOn(process.stderr, 'write');
    await expect(run('fail')).rejects.toMatchObject({ message: 'route GET /x: not found' });
    await expect(run('crash')).rejects.toMatchObject({
      message: 'printed\nfatal error: out of memory',
    });
    await expect(run('silent')).rejects.toMatchObject({ message: 'Gin analyzer process failed' });
    expect(out).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });

  it('terminates the worker when aborted during analysis', async () => {
    const beat = join(root, 'beat');
    const controller = new AbortController();
    const result = run('spin', beat, controller.signal);
    result.catch(() => {});
    await until(() => existsSync(beat));
    controller.abort();
    await expect(result).rejects.toMatchObject({ message: 'The operation was aborted' });
    const { size } = await stat(beat);
    // Absence of further writes can only be observed by giving the worker time to make one.
    await pause(100);
    expect((await stat(beat)).size).toBe(size);
  });

  it('stops go list when aborted while it runs', () =>
    withStuckGo(async (pidFile) => {
      const controller = new AbortController();
      const result = run('echo', '/x', controller.signal);
      result.catch(() => {});
      const pid = await started(pidFile);
      controller.abort();
      await expect(result).rejects.toMatchObject({ message: 'The operation was aborted' });
      expect(alive(pid)).toBe(false);
    }));

  it('does nothing for an already aborted signal', async () => {
    await expect(run('echo', '/x', AbortSignal.abort())).rejects.toMatchObject({
      message: 'The operation was aborted',
    });
  });

  it('says how to get the analyzer when the assets are missing', async () => {
    const { url } = await embeddedDirectory({});
    await expect(
      runWasmAnalyzer(
        { framework: 'gin', root, args: [] },
        new AbortController().signal,
        embedded(url),
      ),
    ).rejects.toThrow('Cannot load the Go analyzer packaged with tinfra');
  });
});

describe('the time limits of the WebAssembly analyzer host', () => {
  it('lets the Go commands compile for longer than the analysis may take', () =>
    withStuckGo(async (pidFile) => {
      vi.useFakeTimers();
      const result = run('echo');
      result.catch(() => {});
      await started(pidFile);
      vi.advanceTimersByTime(299_999);
      await writeFile(join(dirname(pidFile), 'release'), '');
      await expect(result).resolves.toContain('example.test/slow');
    }));

  it('gives the Go commands 5 minutes and stops them', () =>
    withStuckGo(async (pidFile) => {
      vi.useFakeTimers();
      const result = run('echo');
      result.catch(() => {});
      const pid = await started(pidFile);
      vi.advanceTimersByTime(300_000);
      await expect(result).rejects.toMatchObject({
        message:
          'Gin analyzer timed out: go env and go list, which compiles the dependencies, exceeded 5 minutes',
      });
      expect(alive(pid)).toBe(false);
    }));

  it('gives the analysis 30 seconds and stops the worker', async () => {
    const beat = join(root, 'slow-beat');
    vi.useFakeTimers();
    const result = run('spin', beat);
    result.catch(() => {});
    await until(() => existsSync(beat));
    vi.advanceTimersByTime(30_000);
    await expect(result).rejects.toMatchObject({
      message: 'Gin analyzer timed out: analyzing the sources exceeded 30 seconds',
    });
  });
});
