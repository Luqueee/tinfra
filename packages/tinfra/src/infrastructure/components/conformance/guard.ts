/** Imports: only built-ins and files of the component. A violation ends the process, so no `catch` hides it. */
const resolution = `
import { writeSync } from 'node:fs';
import nodeModule from 'node:module';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const exit = process.exit.bind(process);
function block(what) {
  writeSync(2, 'tinfra-guard: blocked ' + what + '\\n');
  exit(70);
}
const builtin = (name) =>
  (nodeModule.isBuiltin(name) && !name.startsWith('bun')) || (Boolean(globalThis.Bun) && /^bun($|:)/.test(name));
const local = (name) => isAbsolute(name) || /^(file:|\\.\\.?(\\/|$))/.test(name);
const inside = (path) => path.startsWith(files + sep);

if (globalThis.Bun) {
  Bun.plugin({
    name: 'tinfra-guard',
    setup(build) {
      build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
        // Bun resolves the \`-e\` script itself first.
        if (builtin(path) || importer === 'bun:main') return undefined;
        const target = path.startsWith('file:') ? fileURLToPath(path) : resolve(dirname(importer), path);
        if (!local(path) || !inside(target)) block('import of "' + path + '"');
        return undefined;
      });
    },
  });
} else {
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (builtin(specifier)) return next(specifier, context);
      if (!local(specifier)) block('import of "' + specifier + '"');
      const result = next(specifier, context);
      if (!result.url.startsWith(pathToFileURL(files + sep).href)) block('import of "' + specifier + '"');
      return result;
    },
  });
}
`;

/**
 * A `.js` file with no `package.json` of the component above it is ESM, whatever a `package.json`
 * above the component says. Files run in place, so none can be added to stop that search.
 */
const esm = `
import { existsSync } from 'node:fs';
function unscoped(path) {
  for (let dir = dirname(path); inside(dir + sep); dir = dirname(dir))
    if (existsSync(dir + sep + 'package.json')) return false;
  return true;
}
if (!globalThis.Bun) {
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (result.url.startsWith('file:') && result.url.endsWith('.js') && unscoped(fileURLToPath(result.url)))
        return { ...result, format: 'module' };
      return result;
    },
  });
}
`;

/** The preload of a process that runs a component in place: it imports only the component's files. */
export const closureScript = (files: string) =>
  `const files = ${JSON.stringify(files)};\n${resolution}${esm}`;

/**
 * Network: loopback and local sockets only. It finds accidents; it is not a sandbox.
 *
 * shortcut: \`Bun.fetch\` is read-only in Bun 1.5.0 and goes unchecked; guard it when Bun allows it.
 */
const network = `
import dgram from 'node:dgram';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';

function check(host) {
  const name = String(host || 'localhost').replace(/^\\[|\\]$/g, '').toLowerCase();
  if (!/^(localhost|::1|(::ffff:)?127\\.\\d+\\.\\d+\\.\\d+)$/.test(name)) block('connection to "' + name + '"');
}
function checkUrl(input) {
  const url = new URL(input?.url ?? input, 'http://localhost');
  if (url.protocol !== 'data:' && url.protocol !== 'blob:') check(url.hostname);
}
function guard(owner, key, inspect) {
  const original = owner?.[key];
  if (typeof original !== 'function') return;
  owner[key] = new Proxy(original, {
    apply(target, self, args) {
      inspect(args);
      return Reflect.apply(target, self, args);
    },
    construct(target, args, next) {
      inspect(args);
      return Reflect.construct(target, args, next);
    },
  });
}
function socket([first, second]) {
  const options = Array.isArray(first) ? first[0] : first;
  if (typeof options === 'object') {
    if (!options.path) check(options.host);
  } else if (typeof options === 'number' || /^\\d+$/.test(options)) {
    check(typeof second === 'string' ? second : undefined);
  }
}
function request([first, second]) {
  const url = typeof first === 'string' || first instanceof URL ? new URL(first) : undefined;
  const options = { ...(url ? undefined : first), ...(typeof second === 'object' ? second : undefined) };
  if (!options.socketPath) check(options.hostname || options.host || url?.hostname);
}
const address = (args) => check(args.find((value) => typeof value === 'string'));

guard(net.Socket.prototype, 'connect', socket);
guard(dgram.Socket.prototype, 'connect', address);
guard(dgram.Socket.prototype, 'send', (args) => address(args.slice(1)));
for (const module of [http, https]) for (const key of ['request', 'get']) guard(module, key, request);
guard(http2, 'connect', ([authority]) => checkUrl(authority));
guard(globalThis, 'fetch', ([input]) => checkUrl(input));
guard(globalThis, 'WebSocket', ([input]) => checkUrl(input));
if (globalThis.Bun) {
  guard(Bun, 'connect', ([options]) => options.unix || check(options.hostname));
  guard(Bun, 'udpSocket', ([options]) => options?.connect && check(options.connect.hostname));
}
nodeModule.syncBuiltinESMExports?.();
`;

/** The preload of the child that loads a component whose files are under `files`. */
export const guardScript = (files: string) =>
  `const files = ${JSON.stringify(files)};\n${resolution}${network}`;
