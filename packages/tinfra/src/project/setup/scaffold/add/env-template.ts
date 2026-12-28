import { constants } from 'node:fs';
import { lstat, open, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

export interface TemplateChange {
  readonly file: string;
  readonly before: string | undefined;
  readonly names: readonly string[];
}

const flags = constants.O_NOFOLLOW | constants.O_NONBLOCK;
const maxBytes = 256 * 1024;

async function entry(file: string) {
  return lstat(file).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  });
}

/** Whether the invocation directory contains .env; never reads its values. */
export async function hasEnv(cwd: string): Promise<boolean> {
  return (await entry(join(cwd, '.env'))) !== undefined;
}

async function read(handle: FileHandle): Promise<string> {
  const info = await handle.stat();
  if (!info.isFile() || info.nlink !== 1 || info.size > maxBytes)
    throw new Error('Cannot safely read .env.example: expected a regular file under 256 KiB');
  const buffer = Buffer.alloc(info.size + 1);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
  if (bytesRead !== info.size) throw new Error('.env.example changed while it was read; try again');
  return buffer.toString('utf8', 0, bytesRead);
}

/** Plans the template beside the Tinfra config; never reads values from the actual .env. */
export async function planTemplate(
  cwd: string,
  required: readonly string[],
  envPresent: boolean,
): Promise<TemplateChange | undefined> {
  const names = required.filter((name) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name));
  if (!names.length) return undefined;
  const file = join(cwd, '.env.example');
  const info = await entry(file);
  if (info === undefined) return envPresent ? undefined : { file, before: undefined, names };
  if (!info.isFile()) throw new Error('Cannot update .env.example: it is not a regular file');
  const handle = await open(file, flags | constants.O_RDONLY);
  try {
    const before = await read(handle);
    const existing = parseEnv(before);
    const missing = names.filter((name) => !Object.hasOwn(existing, name));
    return missing.length ? { file, before, names: missing } : undefined;
  } finally {
    await handle.close();
  }
}

/** Writes names only. Appending preserves every existing byte and refuses a changed template. */
export async function writeTemplate({ file, before, names }: TemplateChange): Promise<void> {
  const end = before?.includes('\r\n') ? '\r\n' : '\n';
  const rows = names.map((name) => `${name}=${end}`).join('');
  if (before === undefined) {
    await writeFile(file, rows, { flag: 'wx' });
    return;
  }
  const handle = await open(file, flags | constants.O_RDWR | constants.O_APPEND);
  try {
    if ((await read(handle)) !== before)
      throw new Error('.env.example changed; no variables were added');
    await handle.writeFile(`${before && !before.endsWith('\n') ? end : ''}${rows}`);
  } finally {
    await handle.close();
  }
}
