import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The compiler uses top-level await and is found at run time, so a worker imports it by URL.
const compileTimeout = 60_000;
const worker = `
process.once('message', async ({ compiler, emitter, file }) => {
  let reply;
  try {
    const { compile, NodeHost, formatDiagnostic } = await import(compiler);
    const { getOpenAPI3 } = await import(emitter);
    const requireSuccess = (diagnostics) => {
      const errors = diagnostics.filter((item) => item.severity === 'error');
      if (errors.length)
        throw new Error('TypeSpec compilation failed:\\n' + errors.map((item) => formatDiagnostic(item)).join('\\n'));
    };
    const program = await compile(NodeHost, file, { noEmit: true });
    requireSuccess(program.diagnostics);
    const services = await getOpenAPI3(program, { 'openapi-versions': ['3.1.0'] });
    const [service] = services;
    if (services.length !== 1 || service.versioned)
      throw new Error('TypeSpec must describe exactly one service without versions');
    requireSuccess([...program.diagnostics, ...service.diagnostics]);
    reply = { document: JSON.stringify(service.document) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  process.send(reply, () => process.exit(0));
});
`;

/** Where the file itself resolves a package, so it is the copy its TypeSpec libraries use. */
function installed(file: string, name: string): string {
  try {
    return pathToFileURL(createRequire(file).resolve(name)).href;
  } catch (cause) {
    throw new Error(`Compiling TypeSpec needs ${name}: install it in your project`, { cause });
  }
}

function document(reply: unknown, code: number | null, output: string): string {
  if (typeof reply === 'object' && reply !== null) {
    if ('document' in reply && typeof reply.document === 'string') return reply.document;
    if ('error' in reply) throw new Error(String(reply.error));
  }
  throw new Error(`The TypeSpec compiler stopped with exit code ${String(code)}\n${output}`);
}

/**
 * Compiles a TypeSpec entrypoint to the JSON text of its OpenAPI 3.1 document, without writing
 * files. This runs the decorators and libraries the project imports, so they must be trusted.
 * Aborting `signal` or exceeding `timeout` milliseconds kills the compiler.
 */
export async function compileDocument(
  path: string,
  signal?: AbortSignal,
  timeout = compileTimeout,
): Promise<string> {
  signal?.throwIfAborted();
  const file = resolve(path);
  const request = {
    file,
    compiler: installed(file, '@typespec/compiler'),
    emitter: installed(file, '@typespec/openapi3'),
  };
  const child = spawn(process.execPath, ['--input-type=module', '-e', worker], {
    cwd: dirname(file),
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    signal,
    timeout,
    // Project code runs in there and could ignore SIGTERM.
    killSignal: 'SIGKILL',
  });
  let output = '';
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  let reply: unknown;
  child.on('message', (message) => (reply = message));
  let failure: Error | undefined;
  child.on('error', (error) => (failure = error));
  const closed = new Promise<void>((done) => child.once('close', () => done()));
  child.send(request);
  await closed;
  signal?.throwIfAborted();
  if (child.killed) throw new Error(`TypeSpec compilation timed out after ${timeout} ms`);
  if (failure) throw failure;
  return document(reply, child.exitCode, output);
}
