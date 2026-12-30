import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { artifacts } from '../../../../dist/artifacts/codegen/index.js';

assert.equal(process.platform, 'darwin', 'This harness requires macOS and LLDB');
const plan = { files: { file: 'hello' }, generator: 'test', dependencies: {}, sources: [] };
const cases = [
  ['staging mkdir', 'mkdtemp', false],
  ['staging mkdir', 'mkdtemp', true],
  ['artifact rename', 'rename', false],
  ['artifact rename', 'rename', true],
  ['manifest rename', 'rename', false],
  ['manifest rename', 'rename', true],
  ['exclusive publication', 'renameatx_np', false],
  ['exclusive publication', 'renameatx_np', true],
];
/** @param {string} path @returns {Promise<Record<string, unknown>>} */
async function snapshot(path) {
  const entries = await readdir(path, { withFileTypes: true });
  /** @type {Record<string, unknown>} */
  const contents = {};
  for (const entry of entries)
    contents[entry.name] = entry.isDirectory()
      ? await snapshot(join(path, entry.name))
      : await readFile(join(path, entry.name));
  return contents;
}
const root = await realpath(await mkdtemp(join(tmpdir(), 'tinfra-real-crash-')));
try {
  for (const [index, [name, symbol, after]] of cases.entries()) {
    const dir = await mkdtemp(join(root, 'case-'));
    const output = join(dir, 'output');
    const code = `import {artifacts} from ${JSON.stringify(new URL('../../../../dist/artifacts/codegen/index.js', import.meta.url).href)}; await artifacts.writeNew(${JSON.stringify(plan)}, ${JSON.stringify(output)});`;
    const script = join(dir, 'debug.py');
    // Break in the real libc call, then at its caller's return address on the same thread.
    await writeFile(
      script,
      `import lldb
import os
import time

matched = False
failed = None
return_bp = None
return_thread = None
expected = ${JSON.stringify(dir)}
symbol = ${JSON.stringify(symbol)}
after = ${after ? 'True' : 'False'}
kind = ${JSON.stringify(name)}

def register(frame, arm, intel):
    name = arm if frame.GetThread().GetProcess().GetTarget().GetTriple().startswith('arm64') else intel
    return frame.FindRegister(name).GetValueAsUnsigned()

def entered(frame, bp_loc, internal_dict):
    global matched, failed, return_bp, return_thread
    process = frame.GetThread().GetProcess()
    error = lldb.SBError()
    if symbol == 'renameatx_np':
        first_ptr = register(frame, 'x1', 'rsi')
        second_ptr = register(frame, 'x3', 'rcx')
    else:
        first_ptr = register(frame, 'x0', 'rdi')
        second_ptr = register(frame, 'x1', 'rsi')
    first = process.ReadCStringFromMemory(first_ptr, 4096, error)
    if not error.Success():
        return False
    if symbol == 'mkdtemp':
        relevant = first.startswith(expected + '/.tinfra-stage-')
    else:
        second = process.ReadCStringFromMemory(second_ptr, 4096, error)
        if not error.Success():
            return False
        if symbol == 'renameatx_np':
            relevant = first.startswith('.tinfra-stage-') and second == 'output'
            if relevant and register(frame, 'x4', 'r8') != 4:
                failed = 'publication did not use RENAME_EXCL'
                return True
        else:
            leaf = 'file' if kind == 'artifact rename' else 'tinfra-manifest.json'
            relevant = first.startswith(expected + '/.tinfra-stage-') and second.startswith(expected + '/.tinfra-stage-') and second.endswith('/' + leaf)
    if not relevant:
        return False
    if not after:
        matched = True
        return True
    target = process.GetTarget()
    if target.GetTriple().startswith('arm64'):
        address = register(frame, 'lr', 'unused')
    else:
        address = process.ReadPointerFromMemory(register(frame, 'sp', 'rsp'), error)
        if not error.Success():
            failed = 'cannot read return address'
            return True
    return_bp = target.BreakpointCreateByAddress(address)
    return_thread = frame.GetThread().GetThreadID()
    return_bp.SetThreadID(return_thread)
    matched = True
    return False

def run(debugger, command, result, internal_dict):
    global failed
    debugger.SetAsync(False)
    target = debugger.GetSelectedTarget()
    bp = target.BreakpointCreateByName(symbol)
    bp.SetScriptCallbackFunction('debug.entered')
    process = target.LaunchSimple(['--input-type=module', '-e', ${JSON.stringify(code)}], None, os.getcwd())
    if after and return_bp and return_bp.GetHitCount() == 1 and process.GetState() == lldb.eStateStopped:
        value = register(process.GetThreadByID(return_thread).GetFrameAtIndex(0), 'x0', 'rax')
        if (value == 0 if symbol == 'mkdtemp' else value != 0):
            failed = 'operation returned ' + str(value)
    elif after:
        failed = 'return breakpoint not hit'
    if failed or not matched or process.GetState() != lldb.eStateStopped:
        result.SetError(
            'boundary not observed: ' + str(failed) + '; state=' + str(process.GetState())
            + '; exit=' + str(process.GetExitStatus()) + ' (' + str(process.GetExitDescription()) + ')'
            + '; breakpoint locations=' + str(bp.GetNumLocations()) + '; hits=' + str(bp.GetHitCount())
            + '; stdout=' + repr(process.GetSTDOUT(65536)) + '; stderr=' + repr(process.GetSTDERR(65536))
        )
        if process.IsValid() and process.GetState() == lldb.eStateStopped:
            process.Kill()
        return
    error = process.Kill()
    deadline = time.monotonic() + 5
    while process.GetExitStatus() == -1 and time.monotonic() < deadline:
        time.sleep(0.01)
    if not error.Success() or process.GetExitStatus() != 9:
        result.SetError('could not verify SIGKILL: ' + str(error) + '; status=' + str(process.GetExitStatus()))
        return
    print('TINFRA_BOUNDARY_AND_SIGKILL_VERIFIED')

def __lldb_init_module(debugger, internal_dict):
    debugger.HandleCommand('command script add -f debug.run tinfra_crash')
`,
    );
    const result = spawnSync(
      'lldb',
      ['-b', '-o', `command script import ${script}`, '-o', 'tinfra_crash', '--', process.execPath],
      { encoding: 'utf8', timeout: 60000 },
    );
    const trace = result.stdout + result.stderr;
    assert.equal(result.status, 0, trace);
    assert.match(trace, /TINFRA_BOUNDARY_AND_SIGKILL_VERIFIED/, trace);
    const entries = await readdir(dir);
    const stages = entries.filter((entry) => entry.startsWith('.tinfra-stage-'));
    assert.equal(
      stages.length,
      index === 0 || index === 7 ? 0 : 1,
      `${name}: unexpected staging state`,
    );
    if (index < 7) {
      assert(!entries.includes('output'), `${name}: unexpected destination`);
      const preserved = await Promise.all(stages.map((stage) => snapshot(join(dir, stage))));
      await artifacts.writeNew(plan, output);
      assert.deepEqual(await artifacts.check(plan, output), []);
      assert.deepEqual(
        await Promise.all(stages.map((stage) => snapshot(join(dir, stage)))),
        preserved,
      );
    } else {
      assert.deepEqual(await artifacts.check(plan, output), []);
      const manifest = await readFile(join(output, 'tinfra-manifest.json'), 'utf8');
      await assert.rejects(artifacts.writeNew(plan, output));
      assert.equal(await readFile(join(output, 'tinfra-manifest.json'), 'utf8'), manifest);
    }
    console.log(`PASS ${after ? 'after' : 'before'} ${name}: real SIGKILL and retry verified`);
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
