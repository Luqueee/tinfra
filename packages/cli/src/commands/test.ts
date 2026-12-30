import { createDemo, testProjects as test } from 'tinfra/project';
import type { SessionOutputs } from 'tinfra';
import type { DemoManager, TestOptions } from 'tinfra/project';
import { log, reportProgress, waitForKept } from '../report';
import { askWebConsent } from './options';

const hooks = {
  onWebConsent: askWebConsent,
  onProgress: reportProgress,
  onStart: () => log.start('Starting resources'),
  onReady: (outputs: SessionOutputs) => {
    const ready = Object.entries(outputs).filter(([, values]) => Object.keys(values).length > 0);
    log.success(`Ready: ${ready.map(([name]) => name).join(', ') || 'no resources'}`);
  },
  onWaitForKept: waitForKept,
  onWarning: (message: string) => log.warn(message),
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => {
    process[stream].write(chunk);
  },
};
export const testProjects = (options: TestOptions = {}) => test({ ...options, ...hooks });

/** How the launcher asks for the demo to be installed: the manager and the argv that runs it. */
function packageManager() {
  const {
    TINFRA_PACKAGE_MANAGER: name,
    TINFRA_PACKAGE_MANAGER_EXECUTABLE: executable,
    TINFRA_PACKAGE_MANAGER_ENTRY: entry,
  } = process.env;
  const manager: DemoManager = name === 'pnpm' || name === 'bun' ? name : 'npm';
  const command: [string, ...string[]] = [executable ?? manager];
  if (entry !== undefined) command.push(entry);
  return { manager, command };
}

/** `tinfra create demo`: the demo in the working directory, installed and then tested. */
export async function runDemo(signal: AbortSignal): Promise<void> {
  const { cwd, manager } = await createDemo({
    ...packageManager(),
    signal,
    onOutput: hooks.onOutput,
  });
  await testProjects({ cwd, runner: 'node:test', files: ['greeting.test.ts'], signal });
  const command = manager === 'bun' ? 'bun run test' : `${manager} test`;
  log.success(`Demo ready in tinfra-demo. Run cd tinfra-demo && ${command} to try it again.`);
}
