import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tinfra } from 'tinfra';
import { docker } from 'tinfra/engines';
import { postgres } from 'tinfra/resources';

/** The one configuration of the run host and of its workers; each migration leaves a mark. */
export function sharedProject(dir: string) {
  const mark = `require('node:fs').appendFileSync(${JSON.stringify(join(dir, 'migrations'))}, 'x')`;
  return tinfra
    .use(docker())
    .bind('db', postgres({ migrate: [process.execPath, '-e', mark] }), { isolate: 'test' });
}

/** The containers that the process `pid` owns, whatever their state. */
export function containersOf(pid: number): readonly string[] {
  const format = '{{.ID}} {{.Label "tinfra.owner"}}';
  const listed = spawnSync(
    'docker',
    ['ps', '-a', '--filter', 'label=tinfra.owner', '--format', format],
    { encoding: 'utf8' },
  );
  if (listed.status !== 0) throw new Error(listed.stderr);
  return listed.stdout
    .split('\n')
    .filter((line) => line.split(':')[1] === String(pid))
    .map((line) => line.split(' ')[0] ?? '');
}
