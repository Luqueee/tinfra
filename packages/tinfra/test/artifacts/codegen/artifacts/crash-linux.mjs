import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { artifacts } from '../../../../dist/artifacts/codegen/index.js';

const plan = { files: { file: 'hello' }, generator: 'test', dependencies: {}, sources: [] };
const cases = [
  ['before staging mkdir', 'call to syscall mkdir'],
  ['after staging mkdir', 'returned from syscall mkdir'],
  ['before artifact rename', 'call to syscall rename'],
  ['after artifact rename', 'returned from syscall rename'],
  ['before manifest rename', 'call to syscall rename'],
  ['after manifest rename', 'returned from syscall rename'],
  ['before publication syscall', 'call to syscall renameat2'],
  ['after publication syscall', 'returned from syscall renameat2'],
];
const root = await mkdtemp('/dev/shm/tinfra-real-crash-');
try {
  for (const [index, [name, stop]] of cases.entries()) {
    const dir = await mkdtemp(join(root, 'case-'));
    const output = join(dir, 'output');
    const moduleUrl = new URL('../../../../dist/artifacts/codegen/index.js', import.meta.url).href;
    const code = `import {artifacts} from ${JSON.stringify(moduleUrl)}; await artifacts.writeNew(${JSON.stringify(plan)}, ${JSON.stringify(output)});`;
    const args = [
      '-q',
      '-batch',
      '-ex',
      'set pagination off',
      '-ex',
      'set debuginfod enabled off',
      '-ex',
      'set confirm off',
      '-ex',
      'catch syscall mkdir mkdirat rename renameat renameat2',
      '-ex',
      'run',
    ];
    for (let i = 0; i < index; i++) args.push('-ex', 'continue');
    args.push('-ex', 'kill', '--args', process.execPath, '--input-type=module', '-e', code);
    const result = spawnSync('gdb', args, { encoding: 'utf8', timeout: 30000 });
    const trace = result.stdout + result.stderr;
    assert.equal(result.status, 0, trace);
    const hits = [...trace.matchAll(/(?:call to|returned from) syscall \w+/g)].map((hit) => hit[0]);
    assert.equal(hits.length, index + 1, trace);
    assert.equal(hits.at(-1), stop, trace);
    assert.match(trace, /\[Inferior 1 \(process \d+\) killed\]/);
    const entries = await readdir(dir);
    if (index < 7) {
      assert(!entries.includes('output'), `${name}: unexpected destination`);
      const stages = entries.filter((entry) => entry.startsWith('.tinfra-stage-'));
      await artifacts.writeNew(plan, output);
      assert.deepEqual(await artifacts.check(plan, output), []);
      const after = await readdir(dir);
      assert(stages.every((stage) => after.includes(stage)));
    } else {
      assert.deepEqual(await artifacts.check(plan, output), []);
      const before = await readFile(join(output, 'tinfra-manifest.json'), 'utf8');
      await assert.rejects(artifacts.writeNew(plan, output));
      assert.equal(await readFile(join(output, 'tinfra-manifest.json'), 'utf8'), before);
    }
    console.log(
      `PASS ${name}: ${index < 7 ? 'destination absent; retry complete; staging preserved' : 'complete destination; retry refused'}`,
    );
  }
  console.log(
    `Node ${process.version}; ${execFileSync('gdb', ['--version'], { encoding: 'utf8' }).split('\n')[0]}; /dev/shm tmpfs`,
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
