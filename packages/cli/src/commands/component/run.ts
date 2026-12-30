import { join } from 'node:path';
import { components } from 'tinfra/project';
import type { ComponentOptions } from 'tinfra/project';
import { log } from '../../report';
import { usage, valueFlag } from '../options';

const actions = ['lock', 'build', 'verify', 'pack'] as const;
type Action = (typeof actions)[number];

const release = (component: { id: string; version: string; identity: string }) =>
  `${component.id}@${component.version} ${component.identity.slice(0, 12)}`;

const report: Record<Action, (options: ComponentOptions) => Promise<void>> = {
  lock: async (options) => {
    for (const { id, version, changed, inputs } of await components.lock(options))
      log.success(
        `${changed ? 'Locked' : 'Unchanged'} ${id}@${version} (${inputs} inputs) in ${join(process.cwd(), 'components.lock')}`,
      );
  },
  build: async (options) => {
    for (const built of await components.build(options))
      log.success(`Built ${release(built)} ${built.directory}`);
  },
  verify: async (options) => {
    for (const built of await components.verify(options))
      log.success(`Verified ${release(built)} ${built.directory}`);
  },
  pack: async (options) => {
    for (const packed of await components.pack(options))
      log.success(`Packed ${release(packed)} ${packed.archive}`);
  },
};

/** `tinfra component <action> <file> [--output <dir>]`: the SDK operation over the file's components. */
export async function componentCommand(
  args: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const [name, ...rest] = args;
  const action = actions.find((candidate) => candidate === name);
  const output = valueFlag(rest, '--output');
  const [file, ...others] = rest.filter((_, index) => !output.consumed.has(index));
  if (!action || file === undefined || file.startsWith('-') || others.length > 0)
    throw new Error(usage);
  await report[action]({
    components: await components.load({ file, signal }),
    signal,
    ...(output.value === undefined ? {} : { output: output.value }),
  });
}
