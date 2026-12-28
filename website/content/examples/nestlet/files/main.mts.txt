import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Machine } from 'nestlet';

const text = new TextDecoder();
await using machine = await Machine.start({ image: 'alpine' });

// Write bytes from memory and read them back. Paths are absolute.
await machine.files.write('/root/note.txt', 'written from memory\n');
process.stdout.write(text.decode(await machine.files.read('/root/note.txt')));

// Upload a file from the host and make it executable.
const directory = await mkdtemp(join(tmpdir(), 'nestlet-files-'));
try {
  const script = join(directory, 'hello.sh');
  await writeFile(script, '#!/bin/sh\necho "uploaded script ran"\n');
  await machine.files.upload(script, '/usr/local/bin/hello', { mode: 0o755 });
} finally {
  await rm(directory, { recursive: true });
}
process.stdout.write(text.decode((await machine.exec(['hello'])).stdout));

// There is no download-to-disk call: read the bytes and write them yourself.
await machine.exec('tar -C /root -czf /tmp/result.tar.gz note.txt');
const archive = await machine.files.read('/tmp/result.tar.gz');
console.log('archive starts with gzip magic:', archive[0] === 0x1f && archive[1] === 0x8b);
