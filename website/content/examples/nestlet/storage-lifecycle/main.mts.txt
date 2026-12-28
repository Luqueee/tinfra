import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNestletClient } from 'nestlet';
import type { Machine } from 'nestlet';

async function sh(machine: Machine, command: string): Promise<string> {
  const result = await machine.exec(command);
  const text = new TextDecoder();
  if (result.exitCode !== 0) throw new Error(`${command}: ${text.decode(result.stderr)}`);
  return text.decode(result.stdout);
}

// Volumes belong to one runtime, so keep one client open while you use them.
const client = createNestletClient();
const { machines } = client;
// A volume is a host directory that machines can mount.
const directory = await mkdtemp(join(tmpdir(), 'nestlet-volume-'));
try {
  await machines.createVolume('docs-data', { path: directory });
  try {
    {
      await using machine = await machines.builder().image('alpine').mount('docs-data', '/data').start();
      await sh(machine, 'echo "in the volume" > /data/report.txt');
      await sh(machine, 'echo "on the machine disk" > /root/notes.txt');
      // A disk snapshot holds the machine disk, not the mounted volumes.
      await machine.snapshot('docs-storage');
    } // The machine and its disk are destroyed here.

    process.stdout.write(`host: ${await readFile(join(directory, 'report.txt'), 'utf8')}`);
    try {
      await using copy = await machines.builder().snapshot('docs-storage').start();
      process.stdout.write(`snapshot: ${await sh(copy, 'cat /root/notes.txt')}`);
      process.stdout.write(`snapshot: ${await sh(copy, 'test -e /data/report.txt || echo "no volume data"')}`);
    } finally {
      // A disk snapshot stays until you remove it.
      await machines.removeSnapshot('docs-storage');
    }
  } finally {
    // Removing a volume only forgets it. The directory is yours to delete.
    await machines.removeVolume('docs-data');
  }
} finally {
  await client.close();
  await rm(directory, { recursive: true });
}
