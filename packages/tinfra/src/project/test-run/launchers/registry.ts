import { bun } from './bun/launch';
import type { Launcher } from './model';
import { node } from './node/launch';
import { vitest } from './vitest/launch';

const launchers = new Map<string, Launcher>([
  ['vitest', vitest],
  ['node:test', node],
  ['bun:test', bun],
]);

/** The launcher registered for a `--runner` value. */
export function launcherFor(runner: string): Launcher {
  const launcher = launchers.get(runner);
  if (!launcher) throw new Error(`Unknown test runner: ${runner}`);
  return launcher;
}
