import { join } from 'node:path';
import { holdComponent, residentLaunch } from '../components';
import {
  createStateDirectory,
  failStart,
  removeStateDirectory,
} from '../../runtime/resources/containers';
import { combineFailures } from '../../runtime/resources';
import { settle, spawnPrivate, stopService } from '../../runtime/resources/processes';
import type { AcquireContext, Lease, Provider } from '../../runtime/resources';
import { launcherScript } from './launcher';
import type { ComponentResourceConfig } from './model';
import { protocolVersion, readReplies } from './protocol';
import { awaitComponent } from './ready';
import type { Starting } from './ready';

type Step = (deadline?: AbortSignal) => Promise<void>;

/** Undo steps, run newest first and once, even when one of them fails. */
function cleanup() {
  const steps: Step[] = [];
  let done: Promise<void> | undefined;
  const run = async (deadline?: AbortSignal) => {
    const failed: unknown[] = [];
    for (const step of steps.toReversed())
      await step(deadline).catch((error) => failed.push(error));
    if (failed.length > 0) throw combineFailures(failed, 'Component cleanup failed');
  };
  return {
    add: (step: Step) => steps.push(step),
    run: (deadline?: AbortSignal) => (done ??= run(deadline)),
  };
}

type Cleanup = ReturnType<typeof cleanup>;

/** Fetches the component and starts its process; every step registers how to undo it. */
async function start(
  config: ComponentResourceConfig,
  inputs: Readonly<Record<string, string>>,
  context: AcquireContext,
  undo: Cleanup,
) {
  const { name, component, cwd, entry } = config;
  const { signal } = context;
  const home = await createStateDirectory();
  undo.add(() => removeStateDirectory(home));
  const held = await holdComponent(component, {
    cwd,
    signal,
    onEvent: ({ type, file }) => {
      if (type === 'fetching' || type === 'waiting')
        context.report(`${name}: ${type}${file === undefined ? '' : ` ${file}`}`);
    },
  });
  undo.add(held.release);
  const { files, command } = await residentLaunch(home, held, launcherScript);
  signal.throwIfAborted();
  context.report(`${name}: starting`);
  const child = spawnPrivate({
    command,
    home,
    start: JSON.stringify({
      version: protocolVersion,
      entry: join(files, entry),
      directory: join(home, 'data'),
      inputs,
    }),
  });
  const stop: Step = (deadline) =>
    settle(stopService(child, deadline), new AbortController().signal);
  undo.add(stop);
  return { child, stop, replies: readReplies(child.reply) };
}

/** Removes `values` from text the process wrote; shorter ones would blank out ordinary text. */
function redacted(text: string, values: () => readonly string[]) {
  let clean = text;
  for (const value of values())
    if (value.length >= 4) clean = clean.replaceAll(value, '[redacted]');
  return clean;
}

/** What the failure of a start says, ending with the engine's own log. */
function startError(name: string, error: unknown, tail: string) {
  const why = error instanceof Error ? error.message : String(error);
  const log = tail ? `\nEnd of its output:\n${tail}` : '';
  return new Error(`Component resource "${name}": ${why}${log}`);
}

function leaseOf<Outputs extends Record<string, string>>(
  starting: Starting,
  outputs: Outputs,
  undo: Cleanup,
): Lease<Outputs> {
  const { child, replies, config } = starting;
  let held: (() => void) | undefined;
  // A death during the start is reported by `ready`, with the log; only a later one fails the lease.
  const failed = new Promise<void>((resolve) => {
    held = resolve;
  }).then(async (): Promise<never> => {
    const error = await Promise.race([child.stopped, replies.violation]);
    throw new Error(`Component resource "${config.name}": its process stopped: ${error.message}`);
  });
  failed.catch(() => {});
  return {
    outputs,
    failed,
    async ready({ signal }) {
      try {
        await awaitComponent(starting, outputs, signal);
      } catch (error) {
        signal.throwIfAborted();
        // Stopping reads the rest of the log; the failure to report is the first one.
        await starting.stop().catch(() => {});
        throw startError(config.name, error, starting.redact(child.output().trimEnd()));
      }
      held?.();
    },
    release: ({ signal }) => undo.run(signal),
  };
}

function hasOutputs<Output extends string>(
  value: Record<string, string>,
  names: readonly Output[],
): value is Record<Output, string> {
  return names.every((name) => name in value);
}

/** The provider of one component resource; `names` are exactly the outputs its entry reports. */
export function componentProvider<Output extends string>(
  names: readonly Output[],
): Provider<ComponentResourceConfig, Record<Output, string>> {
  return {
    kind: 'component',
    ownership: 'owned',
    outputs: names,
    async acquire(config, inputs, context) {
      const undo = cleanup();
      try {
        const { child, stop, replies } = await start(config, inputs, context, undo);
        const outputs = Object.fromEntries(names.map((name) => [name, '']));
        if (!hasOutputs(outputs, names)) throw new Error('Outputs were not prepared');
        // What the child sent counts even when it is rejected: its log may repeat it.
        const values = () => {
          const sent = replies.received();
          return [
            ...Object.values(inputs),
            ...Object.values<string>(outputs),
            ...(sent?.type === 'ready' ? Object.values(sent.outputs) : []),
          ];
        };
        const redact = (text: string) => redacted(text, values);
        return leaseOf({ config, names, child, replies, stop, redact }, outputs, undo);
      } catch (error) {
        return failStart(error, () => undo.run());
      }
    },
  };
}
