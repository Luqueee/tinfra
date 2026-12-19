import { $ } from 'bun';
import { join } from 'node:path';

/** Creates a private (0700) directory under the system temp directory; `mkdir` without `-p` refuses an existing one. */
export async function createTempDirectory(prefix: string): Promise<string> {
  const directory = join(Bun.env.TMPDIR ?? '/tmp', `${prefix}${crypto.randomUUID()}`);
  await $`mkdir ${directory}`.quiet();
  await $`chmod 700 ${directory}`.quiet();
  return directory;
}
