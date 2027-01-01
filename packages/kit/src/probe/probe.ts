import { docker } from 'tinfra/engines';
import { infra } from 'tinfra/project';
import { Effect, Result } from 'effect';
import { validate } from 'tinfra/project';
import type { Manifest } from 'tinfra/project';
import { consentProblem, runsOf } from './consent';
import { diagnose } from './diagnose';
import { environmentOf, projectOf } from './environment';
import { createLogs, redactor, secretValues } from './logs';
import type { ProbeOptions, ProbeProblem, ProbeResult } from './model';
import { createWatcher } from './watch';

const defaultDeadlineMs = 120_000;

function refuse(problems: readonly ProbeProblem[]): ProbeResult {
  return { ok: false, problems };
}

function missingSecrets(
  manifest: Manifest,
  names: ReadonlySet<string>,
  env: ProbeOptions['env'],
): ProbeProblem[] {
  const found: ProbeProblem[] = [];
  for (const binding of manifest.bindings) {
    if (!names.has(binding.name) || binding.kind === 'database') continue;
    for (const item of Object.values(binding.env ?? {}))
      if (typeof item === 'object' && item.kind === 'secret' && env?.[item.name] === undefined)
        found.push({
          name: binding.name,
          code: 'secret-not-set',
          message: `${binding.name} reads ${item.name} from the environment, and it is not set`,
          hint: `Set ${item.name} where the probe runs, or pass env: { ${item.name}: "…" }`,
        });
  }
  return found;
}

/** Hooks SIGINT and SIGTERM for the life of the scope: they abort the session, which releases what it started. */
function interruptible(controller: AbortController, seen: { signal?: NodeJS.Signals }) {
  const handler = (signal: NodeJS.Signals) => {
    seen.signal = signal;
    controller.abort(new Error(`Probe interrupted by ${signal}`));
  };
  return Effect.acquireRelease(
    Effect.sync(() => {
      process.on('SIGINT', handler);
      process.on('SIGTERM', handler);
      return handler;
    }),
    (added) =>
      Effect.sync(() => {
        process.off('SIGINT', added);
        process.off('SIGTERM', added);
      }),
  );
}

/**
 * Starts the bindings of a manifest for real, in a session of their own, and says whether each
 * became ready; when one does not, it says why in terms an agent can act on: the variables the
 * program reported missing, a port open on another address, nothing listening, or how it exited,
 * with the end of its output and secret values replaced by `[redacted]`.
 *
 * It runs project code, so it refuses to start anything unless the caller passes `confirm: true`
 * or allows every command and image it would run, and it lists exactly what it would have run. It
 * has a hard deadline, and stops and releases everything when it ends, when the process is
 * interrupted included. Services inherit the environment of this process.
 *
 * @param manifest - A manifest; an invalid one is reported as problems without starting anything.
 * @param options - Consent, which bindings, the deadline, the project root and the secrets' source.
 */
export async function probe(manifest: Manifest, options: ProbeOptions = {}): Promise<ProbeResult> {
  const invalid = validate(manifest);
  if (invalid.length > 0) return refuse(invalid.map((item) => ({ ...item, name: '*' })));
  const env = options.env ?? process.env;
  const logs = createLogs((text) => redact(text));
  const watcher = createWatcher();
  const environment = environmentOf(manifest, {
    root: options.root ?? process.cwd(),
    env,
    observe: (name) => ({
      output: (line) => logs.push(name, line),
      port: (port) => watcher.watch(name, port),
    }),
  });
  const wanted = options.only ?? Object.keys(environment);
  const unknown = wanted.filter((name) => !(name in environment));
  if (unknown.length)
    return refuse(
      unknown.map((name) => ({
        name,
        code: 'unknown-binding',
        message: `"${name}" is not a binding of the manifest`,
        hint: 'Use the names of the manifest in only',
      })),
    );
  const selected = infra.select(environment, wanted);
  const names = new Set(Object.keys(selected));
  const redact = redactor(
    secretValues(
      manifest.bindings.filter((item) => names.has(item.name)),
      env,
    ),
  );
  const secrets = missingSecrets(manifest, names, env);
  if (secrets.length) return refuse(secrets);
  const consent = consentProblem(runsOf(manifest, names), options);
  if (consent) return refuse([consent]);
  return run(selected, options, { logs, watcher, redact });
}

async function run(
  selected: ReturnType<typeof infra.select>,
  options: ProbeOptions,
  tools: {
    readonly logs: ReturnType<typeof createLogs>;
    readonly watcher: ReturnType<typeof createWatcher>;
    readonly redact: (text: string) => string;
  },
): Promise<ProbeResult> {
  const deadlineMs = options.deadlineMs ?? defaultDeadlineMs;
  const seen: { signal?: NodeJS.Signals } = {};
  const controller = new AbortController();
  const deadline = AbortSignal.timeout(deadlineMs);
  const program = Effect.scoped(
    Effect.gen(function* () {
      yield* interruptible(controller, seen);
      yield* Effect.acquireRelease(Effect.void, () => Effect.sync(() => tools.watcher.stop()));
      const outcome = yield* Effect.result(
        Effect.tryPromise({
          try: async () => {
            const project = projectOf(selected, options.capabilities ?? { containers: docker() });
            const session = await project.runtime.session(Object.keys(selected), {
              signal: AbortSignal.any([controller.signal, deadline]),
            });
            await session.close();
          },
          catch: (error) => error,
        }),
      );
      if (Result.isSuccess(outcome))
        return { ok: true as const, ready: Object.keys(selected).toSorted() };
      if (deadline.aborted) return refuse(timedOut(deadlineMs, tools.logs));
      return refuse(diagnose(outcome.failure, tools));
    }),
  );
  const result = await Effect.runPromise(program);
  if (seen.signal) process.kill(process.pid, seen.signal);
  return result.ok ? result : refuse(result.problems.map((item) => redacted(item, tools.redact)));
}

function redacted(item: ProbeProblem, redact: (text: string) => string): ProbeProblem {
  return {
    ...item,
    message: redact(item.message),
    ...(item.logTail === undefined ? {} : { logTail: redact(item.logTail) }),
  };
}

function timedOut(deadlineMs: number, logs: ReturnType<typeof createLogs>): ProbeProblem[] {
  const output = logs.names().map((name): ProbeProblem => ({
    name,
    code: 'output',
    message: `${name} printed this before the probe was stopped`,
    hint: 'This is the end of its output',
    ...(logs.tail(name) === undefined ? {} : { logTail: logs.tail(name) ?? '' }),
  }));
  return [
    {
      name: '*',
      code: 'deadline',
      message: `The probe did not finish within ${deadlineMs} ms; everything it started was stopped`,
      hint: 'Raise deadlineMs if the program is slow to start (images, builds), or read the output below',
    },
    ...output,
  ];
}
