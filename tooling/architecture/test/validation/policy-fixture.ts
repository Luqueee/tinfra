import { join, resolve } from 'node:path';

export async function repositoryProfiles(): Promise<unknown> {
  const policy: unknown = await Bun.file(resolve('tooling/policies/policy.json')).json();
  if (typeof policy !== 'object' || policy === null || !('profiles' in policy))
    throw new Error('Missing repository profiles');
  return policy.profiles;
}

/** A fresh, unique temporary directory (fails if it already exists). */
export async function tempDir(prefix: string): Promise<string> {
  const directory = join(Bun.env.TMPDIR ?? '/tmp', `${prefix}${crypto.randomUUID()}`);
  await Bun.$`mkdir ${directory}`.quiet();
  return directory;
}

export async function makeDirectory(directory: string): Promise<void> {
  await Bun.$`mkdir -p ${directory}`.quiet();
}

export async function removeTree(target: string): Promise<void> {
  await Bun.$`rm -rf ${target}`.quiet();
}

export async function removeFile(file: string): Promise<void> {
  await Bun.$`rm ${file}`.quiet();
}

export async function linkPath(target: string, link: string): Promise<void> {
  await Bun.$`ln -s ${target} ${link}`.quiet();
}

export async function movePath(from: string, to: string): Promise<void> {
  await Bun.$`mv ${from} ${to}`.quiet();
}
