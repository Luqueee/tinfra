import { deepStrictEqual, notDeepStrictEqual, ok, rejects } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { succeedsSync } from '../../../runtime/resources/processes';
import { cache } from '../../components';
import type { ComponentResource, ComponentResourceConfig } from '../model';

/** One check of the component resource conformance suite. */
export interface ComponentResourceConformanceCheck {
  readonly name: string;
  /** Rejects when the resource breaks the contract. */
  run(): Promise<void>;
}

/** The component resource under test. */
export interface ComponentResourceConformanceOptions {
  /** A declaration of the resource, as a project would bind it. */
  readonly resource: () => ComponentResource;
  /** Values of the `inputs` that are references; literal inputs are used as declared. */
  readonly inputs?: Readonly<Record<string, string>>;
  /**
   * A command that exits 0 only when the instance with these outputs answers; by default the
   * suite connects to the `url` output. Required without one.
   */
  readonly command?: (outputs: Readonly<Record<string, string>>) => readonly [string, ...string[]];
  /** Bound of one start, command and release; default 30000. */
  readonly timeoutMs?: number;
}

type Outputs = Readonly<Record<string, string>>;

const boundOf = (options: ComponentResourceConformanceOptions) => options.timeoutMs ?? 30_000;

function inputsOf(options: ComponentResourceConformanceOptions, resource: ComponentResource) {
  const values: Record<string, string> = {};
  for (const [name, input] of Object.entries(resource.inputs)) {
    const value = options.inputs?.[name] ?? input;
    ok(typeof value === 'string', `Input "${name}" is a reference: give its value in "inputs"`);
    values[name] = value;
  }
  return values;
}

/** One instance through the provider, as a session acquires it; disposing releases it. */
async function launch(
  options: ComponentResourceConformanceOptions,
  signal: AbortSignal = AbortSignal.timeout(boundOf(options)),
  override?: Partial<ComponentResourceConfig>,
) {
  const resource = options.resource();
  const config = { ...resource.config, ...override };
  const lease = await resource.provider.acquire(config, inputsOf(options, resource), {
    id: config.name,
    session: randomUUID(),
    signal,
    capabilities: {},
    report: () => {},
  });
  // A session would abort on this; the checks observe the endpoint instead.
  lease.failed?.catch(() => {});
  const release = () => lease.release({ signal: AbortSignal.timeout(boundOf(options)) });
  await lease.ready({ signal }).catch(async (error: unknown) => {
    await release();
    throw error;
  });
  return { outputs: lease.outputs, release, [Symbol.asyncDispose]: release };
}

/** A script for this runtime that exits 0 when something serves `url`. */
function connectScript(url: string | undefined, http: boolean): readonly string[] {
  ok(url !== undefined, 'The resource has no "url" output: pass "command"');
  const { hostname, port, protocol } = new URL(url);
  const address = {
    host: hostname.replace(/^\[|\]$/g, ''),
    port: Number(port || (protocol === 'https:' ? 443 : 80)),
  };
  const script = http
    ? `fetch(${JSON.stringify(url)}).then(() => process.exit(0), () => process.exit(1))`
    : `require('node:net').connect(${JSON.stringify(address)})
         .on('connect', () => process.exit(0)).on('error', () => process.exit(1))`;
  return ['-e', script];
}

/** Runs synchronously: the caller's event loop is blocked until the instance has answered. */
function answers(options: ComponentResourceConformanceOptions, outputs: Outputs): boolean {
  const timeoutMs = boundOf(options);
  if (options.command) {
    const [file, ...args] = options.command(outputs);
    return succeedsSync(args, { file, timeoutMs });
  }
  const { ready } = options.resource().config;
  const http = 'type' in ready && ready.type === 'http';
  return succeedsSync(connectScript(outputs.url, http), { timeoutMs });
}

/** Whether anything still listens where the released instance did. */
function listening(options: ComponentResourceConformanceOptions, outputs: Outputs): boolean {
  if (outputs.url === undefined) return answers(options, outputs);
  return succeedsSync(connectScript(outputs.url, false), { timeoutMs: boundOf(options) });
}

async function inspectable(options: ComponentResourceConformanceOptions): Promise<void> {
  const { config, provider } = options.resource();
  ok(config.name !== '' && config.entry !== '', 'name and entry are part of the declaration');
  ok(config.component.id !== '', 'the component is part of the declaration');
  ok(provider.outputs.length > 0, 'the outputs are part of the declaration');
}

async function declaredOutputs(options: ComponentResourceConformanceOptions): Promise<void> {
  await using instance = await launch(options);
  const declared = options.resource().provider.outputs;
  deepStrictEqual(Object.keys(instance.outputs).toSorted(), [...declared].toSorted());
}

async function independent(options: ComponentResourceConformanceOptions): Promise<void> {
  await using first = await launch(options);
  await using second = await launch(options);
  notDeepStrictEqual(
    first.outputs.url ?? first.outputs,
    second.outputs.url ?? second.outputs,
    'two instances share an endpoint',
  );
  ok(answers(options, first.outputs), 'the first instance does not serve');
  ok(answers(options, second.outputs), 'the second instance does not serve');
}

async function released(options: ComponentResourceConformanceOptions): Promise<void> {
  await using instance = await launch(options);
  const outputs = { ...instance.outputs };
  await instance.release();
  await instance.release();
  ok(!listening(options, outputs), 'the endpoint still answers after release');
}

async function aborted(options: ComponentResourceConformanceOptions): Promise<void> {
  await rejects(launch(options, AbortSignal.abort()), 'an aborted start must reject');
  const controller = new AbortController();
  let reported: Outputs | undefined;
  // Aborts while the process runs and its endpoint is known, but before it counts as ready.
  const probe = async (outputs: Outputs) => {
    reported = { ...outputs };
    controller.abort();
    return false;
  };
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(boundOf(options))]);
  await rejects(launch(options, signal, { ready: { type: 'probe', probe } }));
  ok(controller.signal.aborted && reported !== undefined, 'the instance never reported outputs');
  ok(!listening(options, reported), 'the endpoint still answers after an aborted start');
}

async function blocked(options: ComponentResourceConformanceOptions): Promise<void> {
  await using instance = await launch(options);
  ok(answers(options, instance.outputs), 'no answer while the event loop was blocked');
}

async function untouched(options: ComponentResourceConformanceOptions): Promise<void> {
  const { component, cwd } = options.resource().config;
  const signal = AbortSignal.timeout(boundOf(options));
  const [pulled] = await cache.pull({ components: [component], cwd, signal });
  ok(pulled, 'the component was not pulled');
  {
    await using instance = await launch(options);
    ok(answers(options, instance.outputs), 'the instance does not serve');
  }
  // Verification compares every entry of the directory with its manifest, additions included.
  const checked = await cache.verify({ signal });
  const entry = checked.find(({ identity }) => identity === pulled.identity);
  ok(entry?.valid, `use changed the cached files: ${entry?.reason ?? 'the entry is gone'}`);
}

const checks = [
  ['is inspectable without fetching', inspectable],
  ['becomes ready with exactly the declared outputs', declaredOutputs],
  ['runs two instances with different endpoints that both serve', independent],
  ['releases more than once and frees the endpoint', released],
  ['rejects an aborted start and leaves nothing serving', aborted],
  ["answers while the caller's event loop is blocked", blocked],
  ['leaves the cached files unchanged', untouched],
] as const;

/**
 * The checks every component resource must pass. They fetch the component unless it is cached and
 * run its code.
 *
 * @param options - The resource under test and how to reach an instance of it.
 * @returns Checks to run one by one from your test runner.
 * @example
 * ```ts
 * for (const check of conformance.componentResource({ resource: () => queue }))
 *   it(check.name, () => check.run());
 * ```
 */
export function runComponentResourceConformance(
  options: ComponentResourceConformanceOptions,
): readonly ComponentResourceConformanceCheck[] {
  return checks.map(([name, run]) => ({ name, run: () => run(options) }));
}
