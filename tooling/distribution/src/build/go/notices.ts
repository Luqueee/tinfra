import { $ } from 'bun';
import { join } from 'node:path';
import { exec } from '../../process';

export type GoModule = { readonly name: string; readonly version: string };

/** The local toolchain only, whatever the caller's Go configuration. */
export const goBuildEnv = () => ({
  ...Bun.env,
  GOTOOLCHAIN: 'local',
  GOFLAGS: '',
  GOWORK: 'off',
});

async function copyNotices(source: string, destination: string): Promise<void> {
  await $`mkdir -p ${destination}`.quiet();
  if (!(await Bun.file(join(source, 'LICENSE')).exists()))
    throw new Error(`Missing license in ${source}`);
  for (const file of ['LICENSE', 'PATENTS', 'NOTICE']) {
    const noticeFile = Bun.file(join(source, file));
    if (await noticeFile.exists()) await Bun.write(join(destination, file), noticeFile);
  }
}

/** Copies the notices of Go and of every module compiled into a build of `analyzer`. */
export async function copyGoNotices(
  analyzer: string,
  modules: readonly GoModule[],
  notices: string,
): Promise<void> {
  const env = goBuildEnv();
  const goroot = exec('go', ['env', 'GOROOT'], { env }).trim();
  // Distribution packages of Go leave its licence out of GOROOT. The build still works there;
  // release verification rejects a tarball without it.
  if (await Bun.file(join(goroot, 'LICENSE')).exists())
    await copyNotices(goroot, join(notices, 'go'));
  else console.warn(`warning: no LICENSE in ${goroot}; this build of tinfra cannot be released`);
  for (const { name, version } of modules) {
    const [moduleVersion, dir] = exec('go', ['list', '-m', '-f', '{{.Version}}\n{{.Dir}}', name], {
      cwd: analyzer,
      env,
    })
      .trim()
      .split('\n');
    if (moduleVersion !== version || !dir)
      throw new Error(`Cannot locate embedded module ${name}@${version}`);
    await copyNotices(dir, join(notices, `${name}@${version}`));
  }
}
