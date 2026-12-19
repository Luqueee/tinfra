import path from 'node:path';

export type DirectoryEntry = {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink: boolean;
};

async function scan(directory: string, pattern: string, onlyFiles: boolean): Promise<string[]> {
  const names: string[] = [];
  for await (const name of new Bun.Glob(pattern).scan({ cwd: directory, onlyFiles, dot: true }))
    names.push(name.endsWith('/') ? name.slice(0, -1) : name);
  return names;
}

// Bun has no readdir with entry types: regular files, real directories (`*/`) and everything
// else listed by `*` (symlinks, specials) are three scans; Bun.file().stat() follows symlinks.
export async function listDirectory(directory: string): Promise<DirectoryEntry[]> {
  const [all, files, directories] = await Promise.all([
    scan(directory, '*', false),
    scan(directory, '*', true),
    scan(directory, '*/', false),
  ]);
  const fileNames = new Set(files);
  const directoryNames = new Set(directories);
  return all.toSorted().map((name) => ({
    name,
    isFile: fileNames.has(name),
    isDirectory: directoryNames.has(name),
    isSymbolicLink: !fileNames.has(name) && !directoryNames.has(name),
  }));
}

export async function readText(file: string): Promise<string> {
  return await Bun.file(file).text();
}

export async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readText(file));
}

export async function pathExists(target: string): Promise<boolean> {
  return await Bun.file(target)
    .stat()
    .then(
      () => true,
      () => false,
    );
}

export async function directoryExists(target: string): Promise<boolean> {
  return await Bun.file(target)
    .stat()
    .then(
      (stat) => stat.isDirectory(),
      () => false,
    );
}

export async function isRegularFile(file: string): Promise<boolean> {
  const entries = await listDirectory(path.dirname(file)).catch(() => []);
  return entries.some((entry) => entry.name === path.basename(file) && entry.isFile);
}

export async function realPath(target: string): Promise<string> {
  await Bun.file(target).stat();
  const result = await Bun.$`realpath -- ${target}`.quiet();
  return result.text().trimEnd();
}
