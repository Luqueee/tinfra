// D10: one resilience test, unmodified, for every process/container pair of Checkout and Billing.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

const project = fileURLToPath(new URL('./project/', import.meta.url));
const cli = fileURLToPath(new URL('../../../../../cli/dist/commands/bin.js', import.meta.url));
const CASES = ['first.case.ts', 'second.case.ts', 'cancelled.case.ts', 'control.case.ts'];

/** `network: 'host'` reaches the host only with a Linux engine that is not inside a VM. */
function unsupported(): string | undefined {
  if (process.platform !== 'linux') return `${process.platform} has no Linux engine of its own`;
  const { stdout } = spawnSync('docker', ['info', '--format', '{{.OperatingSystem}}']);
  return String(stdout).includes('Docker Desktop') ? 'Docker Desktop runs in a VM' : undefined;
}
const why = unsupported();

// A meeting point for tests of different workers: it answers all of them once `of` have arrived.
const waiting = new Map<string, ServerResponse[]>();
const meetings = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://meet');
  const held = [...(waiting.get(url.pathname) ?? []), response];
  waiting.set(url.pathname, held);
  if (held.length < Number(url.searchParams.get('of'))) return;
  waiting.delete(url.pathname);
  for (const one of held) one.end();
});
let root = '';
let meet = '';
let app = '';

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'topologies-'));
  // A test that cannot run fails and says so: it never passes, and it is never skipped.
  if (why) throw new Error(`NOT RUN: the D10 topologies need network: 'host' on Linux; ${why}.`);
  app = join(root, 'app');
  mkdirSync(app);
  // Kept as text so that no tool of this repository reads them as its own sources: they run on Bun.
  for (const file of ['billing.mjs', 'checkout.mjs', 'schema.mjs']) {
    copyFileSync(new URL(`./app/${file}.txt`, import.meta.url), join(app, file));
  }
  meetings.listen(0, '127.0.0.1');
  await once(meetings, 'listening');
  const address = meetings.address();
  if (typeof address === 'object' && address) meet = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  meetings.closeAllConnections();
  meetings.close();
  // What the run writes beside the project: generated declarations and the cache of Vitest.
  for (const written of ['.tinfra', 'node_modules']) {
    rmSync(join(project, written), { recursive: true, force: true });
  }
  if (root) rmSync(root, { recursive: true, force: true });
});

const Evidence = z.object({
  role: z.string(),
  pid: z.number(),
  keys: z.array(z.string()),
  urls: z.object({
    checkout: z.string(),
    proxy: z.string(),
    billing: z.string(),
    database: z.string(),
    session: z.string(),
  }),
  met: z.array(z.object({ point: z.string(), arrived: z.number(), left: z.number() })),
  request: z.object({ started: z.number(), ended: z.number() }).optional(),
});
type Evidence = z.infer<typeof Evidence>;

interface Ran {
  readonly run: string;
  readonly temporary: string;
  readonly records: Evidence[];
}

/** Runs the four case files with `tinfra test`, and returns what each one recorded. */
async function cell(checkout: string, billing: string): Promise<Ran> {
  const run = randomBytes(6).toString('hex');
  const temporary = join(root, run);
  const evidence = join(root, `${run}.jsonl`);
  mkdirSync(temporary);
  waiting.clear();
  const child = spawn(process.execPath, [cli, 'test', '--runner=vitest', ...CASES], {
    cwd: project,
    env: {
      ...process.env,
      CI: 'true',
      NO_COLOR: '1',
      TMPDIR: temporary,
      TOPOLOGY_RUN: run,
      TOPOLOGY_APP: app,
      TOPOLOGY_PORTS: String(randomInt(20_000, 30_000)),
      TOPOLOGY_CHECKOUT: checkout,
      TOPOLOGY_BILLING: billing,
      TOPOLOGY_MEET: meet,
      TOPOLOGY_EVIDENCE: evidence,
    },
    timeout: 150_000,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => (output += chunk));
  }
  const closed: unknown[] = await once(child, 'close');
  const status = closed[0];
  expect(status, output).toBe(0);
  expect(output).toContain('4 passed');
  const records = readFileSync(evidence, 'utf8')
    .trim()
    .split('\n')
    .map((line) => Evidence.parse(JSON.parse(line)));
  return { run, temporary, records };
}

/** The three checks were armed at once, and the clean purchase happened inside that time. */
function overlapped(records: Evidence[]) {
  const armed = records.filter(({ role }) => role !== 'control');
  const lost = armed.map(({ met }) => met.find(({ point }) => point === 'lost'));
  const clean = armed.map(({ met }) => met.find(({ point }) => point === 'clean'));
  const from = Math.max(...lost.map((one) => one?.arrived ?? Infinity));
  const to = Math.min(...clean.map((one) => one?.left ?? -Infinity));
  const request = records.find(({ role }) => role === 'control')?.request;
  expect(new Set(records.map(({ pid }) => pid)).size).toBe(4);
  expect(request?.started).toBeGreaterThanOrEqual(from);
  expect(request?.ended).toBeLessThanOrEqual(to);
  return { allArmedAt: from, cleanRequest: request, firstReleaseAt: to };
}

function listening(url: string): Promise<boolean> {
  const { hostname, port } = new URL(url);
  const socket = connect(Number(port), hostname);
  return once(socket, 'connect').then(
    () => Boolean(socket.destroy()),
    () => false,
  );
}

const docker = (...args: string[]) => execFileSync('docker', args).toString().trim();

/** No container, network, listener, process or temporary file of the run is left. */
async function cleanedUp({ run, temporary, records }: Ran) {
  for (const session of new Set(records.map(({ urls }) => urls.session))) {
    expect(session).not.toBe('');
    const filter = `label=tinfra.session=${session}`;
    expect(docker('ps', '-aq', '--filter', filter)).toBe('');
    expect(docker('network', 'ls', '-q', '--filter', filter)).toBe('');
  }
  expect(docker('ps', '-aq', '--filter', `volume=/app-${run}`)).toBe('');
  for (const { urls } of records) {
    for (const url of [urls.checkout, urls.proxy, urls.billing, urls.database]) {
      expect(await listening(url), url).toBe(false);
    }
  }
  const processes = spawnSync('pgrep', ['-af', app]);
  expect(String(processes.stdout)).toBe('');
  expect(readdirSync(temporary)).toEqual([]);
}

describe('the same resilience test on four topologies', () => {
  it.each([
    ['process', 'process'],
    ['process', 'container'],
    ['container', 'process'],
    ['container', 'container'],
  ])(
    'passes with Checkout in a %s and Billing in a %s',
    async (checkout, billing) => {
      const ran = await cell(checkout, billing);
      const roles = ran.records.map(({ role }) => role).toSorted();
      expect(roles).toEqual(['cancelled', 'control', 'first', 'second']);
      // Nothing is shared: each test has its own route, database and keys.
      for (const name of ['checkout', 'proxy', 'billing', 'database'] as const) {
        expect(new Set(ran.records.map(({ urls }) => urls[name])).size, name).toBe(4);
      }
      const keys = ran.records.flatMap((record) => record.keys.filter((key) => key !== 'clean'));
      expect(new Set(keys).size).toBeGreaterThanOrEqual(6);
      const overlap = overlapped(ran.records);
      await cleanedUp(ran);
      const engine = docker('version', '--format', '{{.Server.Version}} {{.Server.Os}}');
      console.log(JSON.stringify({ checkout, billing, engine, overlap }));
    },
    180_000,
  );
});
