import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ContainerConformanceCheck, ContainerRuntime } from '../model';

const files: Readonly<Record<string, string>> = {
  '.dockerignore': 'ignored.txt\nsub/ignored.txt\n',
  'keep.txt': 'keep',
  'ignored.txt': 'ignored',
  'sub/keep.txt': 'keep',
  'sub/ignored.txt': 'ignored',
};

async function writeContext(dir: string, dockerfile: string): Promise<void> {
  for (const [name, content] of Object.entries({ ...files, Dockerfile: dockerfile })) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), content);
  }
}

async function listed(runtime: ContainerRuntime, image: string): Promise<readonly string[]> {
  const signal = new AbortController().signal;
  const container = await runtime.run(
    { image, pull: 'never', labels: {}, ports: [], command: ['sleep', '60'], stopTimeoutMs: 0 },
    { signal },
  );
  try {
    const result = await container.exec(['find', '/ctx', '-type', 'f'], { signal });
    return result.stdout.split('\n').filter(Boolean).toSorted();
  } finally {
    await container.remove({ signal });
  }
}

async function failure(runtime: ContainerRuntime, dir: string, image: string): Promise<string> {
  await writeContext(dir, `FROM ${image}\nRUN echo tinfra-build-marker && exit 1\n`);
  try {
    await runtime.build({ context: dir }, { signal: new AbortController().signal });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('A failing build resolved');
}

/** Builds a context, checks what the image holds and that a failing build says why. */
export function buildCheck(runtime: ContainerRuntime, image: string): ContainerConformanceCheck {
  return {
    name: 'builds an image from a context and reports a failed build',
    async run() {
      const dir = await mkdtemp(join(tmpdir(), 'tinfra-build-'));
      try {
        await writeContext(dir, `FROM ${image}\nCOPY . /ctx/\n`);
        const signal = new AbortController().signal;
        const tag = await runtime.build({ context: dir }, { signal });
        if ((await runtime.build({ context: dir }, { signal })) !== tag)
          throw new Error('The same build options must give the same image reference');
        const found = await listed(runtime, tag);
        for (const name of ['/ctx/Dockerfile', '/ctx/keep.txt', '/ctx/sub/keep.txt'])
          if (!found.includes(name)) throw new Error(`The image is missing ${name}`);
        if (found.some((name) => name.endsWith('ignored.txt')))
          throw new Error('A file listed in .dockerignore reached the image');
        if (!(await failure(runtime, dir, image)).includes('tinfra-build-marker'))
          throw new Error('A failed build did not report the end of its output');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
