import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

type Filter = (path: string) => boolean;

/** The `.dockerignore` of a context as a filter that keeps what is not ignored; keeps all without one. */
async function loadFilter(context: string): Promise<{ keep: Filter; negated: boolean }> {
  const text = await readFile(join(context, '.dockerignore'), 'utf8').catch(() => undefined);
  if (text === undefined) return { keep: () => true, negated: false };
  const { default: dockerignore } = await import('@balena/dockerignore').catch((cause: unknown) => {
    throw new Error(
      'Missing Tinfra dependency "@balena/dockerignore"; repair your Tinfra installation',
      {
        cause,
      },
    );
  });
  const keep = dockerignore({ ignorecase: false }).add(text).createFilter();
  return { keep, negated: /^\s*!/m.test(text) };
}

type Listing = { readonly files: string[]; readonly dirs: string[] };

async function list(
  context: string,
  dir: string,
  keep: Filter,
  negated: boolean,
): Promise<Listing> {
  const listing: Listing = { files: [], dirs: [] };
  for (const entry of await readdir(join(context, dir), { withFileTypes: true })) {
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      // A negated pattern can bring back a file inside an ignored directory, so look inside it.
      if (negated || keep(path)) listing.dirs.push(path);
    } else if (keep(path)) listing.files.push(path);
  }
  return listing;
}

/**
 * The files of a build context that its `.dockerignore` does not exclude, as relative POSIX paths.
 * The API sends exactly these, as the CLI does, whatever the depth of an ignored file.
 *
 * @param context - Absolute path of the context.
 */
export async function contextFiles(context: string): Promise<string[]> {
  const { keep, negated } = await loadFilter(context);
  const files: string[] = [];
  const pending = [''];
  while (pending.length > 0) {
    const found = await list(context, pending.pop() ?? '', keep, negated);
    files.push(...found.files);
    pending.push(...found.dirs);
  }
  return files.toSorted();
}
