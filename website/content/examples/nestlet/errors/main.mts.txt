import { setTimeout as sleep } from 'node:timers/promises';
import { Machine, MachineError } from 'nestlet';

async function show(label: string, operation: () => Promise<unknown>): Promise<void> {
  try {
    await operation();
    console.log(`${label}: ok`);
  } catch (error) {
    if (!(error instanceof MachineError)) throw error;
    console.log(`${label}: ${error.kind}`);
  }
}

await using machine = await Machine.start({ image: 'alpine' });

await show('exec past its timeout', () => machine.exec('sleep 5', { timeoutMs: 1_000 }));
await show('read a missing file', () => machine.files.read('/missing'));
await show('write without a parent directory', () => machine.files.write('/no/such/file', 'x'));

const long = await machine.exec('echo 0123456789', { maxOutputBytes: 4 });
console.log('truncated:', long.stdoutTruncated, new TextDecoder().decode(long.stdout));

// Cancellation: aborting the signal kills the process in the guest.
const controller = new AbortController();
await using sleeper = await machine.spawn(['sleep', '60'], { signal: controller.signal });
await sleep(100);
controller.abort();
try {
  await sleeper.exited;
} catch {
  console.log('cancelled process: killed');
}

// The machine is still usable.
console.log('after:', (await machine.exec('true')).exitCode);
