'use strict';
// One analysis of the WebAssembly Go analyzer. The host evaluates this file in a fresh worker
// thread and terminates it afterwards; see `sources/go/helper/wasm` for the protocol.
const nodeFs = process.getBuiltinModule('node:fs');
const vm = process.getBuiltinModule('node:vm');
const threads = process.getBuiltinModule('node:worker_threads');
const { parentPort } = threads;
const data = /** @type {unknown} */ (threads.workerData);
/**
 * What `wasm_exec.js` adds to the global scope, and what the analyzer leaves there.
 *
 * @type {{
 *   Go?: new () => {
 *     importObject: WebAssembly.Imports,
 *     exit: (code: number) => void,
 *     run: (instance: WebAssembly.Instance) => Promise<void>,
 *   },
 *   tinfraResponse?: unknown,
 * }}
 */
const scope = globalThis;

// Nothing the Go runtime prints may reach the caller's output; it is sent to the host instead.
// The bytes are copied: posting a view would clone the whole WebAssembly memory behind it.
/** @param {Uint8Array} bytes */
const log = (bytes) => parentPort?.postMessage({ log: new Uint8Array(bytes) }, []);
const fs = {
  ...nodeFs,
  // Only the Go runtime's own printing uses this.
  /**
   * @param {number} _fd
   * @param {Uint8Array} buffer
   */
  writeSync(_fd, buffer) {
    log(buffer);
    return buffer.length;
  },
  /**
   * @param {[fd: number, buffer: Uint8Array, offset: number, length: number,
   *   position: number | null, callback: (error: Error | null, written: number) => void]} call
   */
  write(...call) {
    const [fd, buffer, offset, length, , callback] = call;
    if (fd !== 1 && fd !== 2) {
      nodeFs.write(...call);
      return;
    }
    log(buffer.subarray(offset, offset + length));
    callback(null, length);
  },
};
/** @param {unknown[]} values */
const print = (...values) => log(Buffer.from(`${values.map(String).join(' ')}\n`));
console.log = console.warn = console.error = print;

/** The `fs` calls of Go's `syscall` package that take paths. */
const pathCalls = [
  'chmod',
  'chown',
  'lchown',
  'link',
  'lstat',
  'mkdir',
  'open',
  'readdir',
  'readlink',
  'rename',
  'rmdir',
  'stat',
  'symlink',
  'truncate',
  'unlink',
  'utimes',
];

/** @param {string} path */
const virtual = (path) =>
  path
    .replace(/^\\\\\?\\/, '')
    .replaceAll('\\', '/')
    .replace(/^[A-Za-z]:/, '/$&');

/**
 * On a Windows host Go works with virtual `/C:/dir/file` paths, while Node takes and returns
 * Windows ones. Returns the `path` module Go must see, after rewiring its `fs` and working directory.
 */
function windowsPaths() {
  const base = process.cwd();
  const cwd = virtual(base);
  process.cwd = () => cwd;
  /** @param {unknown} value */
  const native = (value) => {
    if (typeof value !== 'string') return value;
    return /^(?:\/|[A-Za-z]:)/.test(value)
      ? value.replace(/^\/([A-Za-z]:)(?:\/|$)/, '$1/')
      : `${base}/${value}`;
  };
  for (const name of pathCalls) {
    /** @type {unknown} */
    const call = Reflect.get(nodeFs, name);
    if (typeof call !== 'function') continue;
    Reflect.set(fs, name, (/** @type {unknown[]} */ ...args) => {
      Reflect.apply(call, nodeFs, args.map(native));
    });
  }
  // The only call that returns a path: a link or junction target.
  Reflect.set(
    fs,
    'readlink',
    (
      /** @type {string} */ path,
      /** @type {(error: Error | null, target?: string) => void} */ callback,
    ) =>
      nodeFs.readlink(String(native(path)), (error, target) =>
        callback(error, error ? undefined : virtual(target)),
      ),
  );
  return process.getBuiltinModule('node:path').posix;
}

/** The host's message: the compiled module, the `wasm_exec.js` source and the request. */
function input() {
  if (
    typeof data !== 'object' ||
    data === null ||
    !('module' in data && data.module instanceof WebAssembly.Module) ||
    !('runtime' in data && typeof data.runtime === 'string') ||
    !('request' in data && typeof data.request === 'object' && data.request !== null)
  )
    throw new TypeError('Invalid analyzer worker input');
  return { module: data.module, runtime: data.runtime, request: data.request };
}

async function main() {
  const { module, runtime, request } = input();
  const windows = 'windows' in request && request.windows === true;
  Object.assign(globalThis, {
    fs,
    path: windows ? windowsPaths() : process.getBuiltinModule('node:path'),
    tinfraRequest: request,
  });
  // `wasm_exec.js` reads `globalThis.fs` and `globalThis.path`, so it is evaluated after them.
  vm.runInThisContext(runtime, { filename: 'wasm_exec.js' });
  if (!scope.Go) throw new Error('wasm_exec.js did not define Go');
  const go = new scope.Go();
  // A non-zero exit leaves no response; the host reports what was printed.
  go.exit = () => {};
  await go.run(await WebAssembly.instantiate(module, go.importObject));
  parentPort?.postMessage({ response: scope.tinfraResponse }, []);
}

void main();
