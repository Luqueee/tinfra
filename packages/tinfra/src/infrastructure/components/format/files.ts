import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Opens a regular file without following a final link; anything else is rejected. */
export async function openRegular(path: string) {
  // O_NONBLOCK: opening a FIFO must not hang.
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const status = await handle.stat().catch(async (error: unknown) => {
    await handle.close();
    throw error;
  });
  if (status.isFile()) return { handle, size: status.size, links: status.nlink };
  await handle.close();
  throw new Error('Not a regular file');
}

/** The content of a regular file of at most `limit` bytes, or undefined when it is larger. */
export async function readRegular(path: string, limit: number): Promise<Buffer | undefined> {
  const { handle, size } = await openRegular(path);
  try {
    return size > limit ? undefined : await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function hashRegular(path: string) {
  const { handle, size, links } = await openRegular(path);
  try {
    const hash = createHash('sha256');
    const buffer = new Uint8Array(1024 * 1024);
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) return { size, links, sha256: hash.digest('hex') };
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
}

export async function atomicWrite(path: string, content: string | Uint8Array): Promise<void> {
  const temporary = join(dirname(path), `.tinfra-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
