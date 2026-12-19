import { $ } from 'bun';
import { join } from 'node:path';
import ts from 'typescript';
import type { DistributionPackage } from '../workspaces';

async function files(directory: string): Promise<string[]> {
  if (
    !(await Bun.file(directory)
      .stat()
      .then(
        () => true,
        () => false,
      ))
  )
    return [];
  return (
    await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: directory, dot: true }))
  ).toSorted();
}

async function digest(root: string, paths: readonly string[], identity = ''): Promise<string> {
  const hash = new Bun.CryptoHasher('sha256').update(identity);
  for (const path of paths) {
    const bytes = await Bun.file(join(root, path)).bytes();
    hash.update(`${path}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex');
}

function outputs(root: string, packages: readonly DistributionPackage[]): Promise<string[][]> {
  return Promise.all(packages.map((item) => files(join(root, item.path, 'dist'))));
}

async function configuration(
  root: string,
  packages: readonly DistributionPackage[],
): Promise<string> {
  const tooling = [
    'tooling/distribution/src/build',
    'tooling/distribution/src/process',
    'tooling/distribution/src/workspaces',
  ];
  return digest(
    root,
    [
      'bun.lock',
      'patches/@grpc%2Fgrpc-js@1.14.3.patch',
      'package.json',
      'tsconfig.base.json',
      'tooling/policies/registry.json',
      ...(
        await Promise.all(
          tooling.map(async (dir) => (await files(join(root, dir))).map((file) => join(dir, file))),
        )
      ).flat(),
      ...packages.flatMap(({ path }) => [join(path, 'package.json'), join(path, 'tsconfig.json')]),
    ],
    `${process.versions.bun}\0${ts.version}`,
  );
}

/** Keeps TypeScript's own incremental state, and tracks which packages need a fresh JS bundle. */
export async function buildState(
  root: string,
  packages: readonly DistributionPackage[],
  clean: boolean,
) {
  const stampFile = Bun.file(join(root, '.tinfra-build.tsbuildinfo'));
  const previous = (await stampFile.exists()) ? (await stampFile.text()).split('\n') : [];
  const tree = await Promise.all(packages.map(({ path }) => files(join(root, path, 'src'))));
  const config = await configuration(root, packages);
  const shape = (dist: string[][]) => JSON.stringify([config, tree, dist]);
  const hashes = await Promise.all(
    packages.map(({ path }, index) => digest(join(root, path, 'src'), tree[index] ?? [])),
  );
  const rebuild = clean || previous[0] !== shape(await outputs(root, packages));
  // Invalidate before changing artifacts: an interrupted build must not leave a valid stamp.
  await $`rm -f ${stampFile.name}`.quiet();
  return {
    rebuild,
    bundle: (index: number) => rebuild || hashes[index] !== previous[index + 1],
    finish: async () => {
      await Bun.write(stampFile, [shape(await outputs(root, packages)), ...hashes].join('\n'));
    },
  };
}
