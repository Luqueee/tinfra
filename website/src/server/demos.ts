import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { withRelease } from '../lib/release';
import type { Demo, DemoFile, DemoStep } from '../types/demo';
import { virtualContent } from './virtual-content';

type Manifest = Omit<Demo, 'id' | 'files'> & { files: Omit<DemoFile, 'content'>[] };

const listFields = ['architecture', 'requirements', 'related', 'files', 'steps', 'assertions'];

function isManifest(value: unknown): value is Manifest {
  if (typeof value !== 'object' || value === null) return false;
  const fields = new Map<string, unknown>(Object.entries(value));
  return (
    ['title', 'problem', 'path'].every((key) => typeof fields.get(key) === 'string') &&
    listFields.every((key) => Array.isArray(fields.get(key))) &&
    typeof fields.get('commands') === 'object'
  );
}

async function readManifest(directory: string, id: string) {
  const manifest: unknown = JSON.parse(
    withRelease(await readFile(path.join(directory, id, 'demo.json'), 'utf8')),
  );
  if (!isManifest(manifest)) throw new Error(`Invalid demo ${id}: demo.json is missing fields`);
  return manifest;
}

/** One copy of every upstream file (or line range), shared by the demos that show it. */
function sourcePath({ name, upstream, lines }: Manifest['files'][number]) {
  if (!upstream) return `create-demo/${name}`;
  return lines ? `${upstream}.L${lines}` : upstream;
}

/** Nestlet demos show the same example files the docs include. Both carry a `.txt` suffix on disk. */
function filePath(directory: string, manifest: Manifest, file: Manifest['files'][number]) {
  return manifest.library === 'nestlet'
    ? path.join(directory, '..', manifest.path.replace(/^content\//, ''), `${file.name}.txt`)
    : path.join(directory, 'sources', `${sourcePath(file)}.txt`);
}

function stepRanges({ lines, file: name }: DemoStep, files: DemoFile[]) {
  if (typeof lines === 'object') {
    return Object.entries(lines).map(([language, range]) => ({
      lines: range,
      file: files.find((file) => file.language === language),
      name: language,
    }));
  }
  return name ? [{ lines, file: files.find((file) => file.name === name), name }] : [];
}

function checkStep(demo: Demo, step: DemoStep) {
  function fail(message: string): never {
    throw new Error(`Invalid demo ${demo.id}, step "${step.title}": ${message}`);
  }
  if (!demo.architecture.includes(step.node)) fail(`unknown node "${step.node}"`);
  for (const { lines, file, name } of stepRanges(step, demo.files)) {
    if (!file) fail(`unknown file "${name}"`);
    const [from, to = from] = (lines ?? '').split('-').map(Number);
    if (!(from >= 1 && to >= from && to <= file.content.trimEnd().split('\n').length))
      fail(`lines "${lines}" are outside ${file.name}`);
  }
}

async function readDemo(directory: string, id: string): Promise<Demo> {
  const manifest = await readManifest(directory, id);
  const files = await Promise.all(
    manifest.files.map(async (file) => ({
      ...file,
      content: await readFile(filePath(directory, manifest, file), 'utf8'),
    })),
  );
  const demo = { ...manifest, id, files };
  for (const step of demo.steps) checkStep(demo, step);
  return demo;
}

export function demoContent() {
  return virtualContent(
    'demos',
    async (directory) => {
      const ids = (await readdir(directory, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && entry.name !== 'sources')
        .map((entry) => entry.name)
        .toSorted();
      const demos = await Promise.all(ids.map((id) => readDemo(directory, id)));
      return `export const demos = ${JSON.stringify(Object.fromEntries(demos.map((demo) => [demo.id, demo])))};`;
    },
    ['examples'],
  );
}
