import { exec } from '../process';
import { $ } from 'bun';
import { join, resolve } from 'node:path';
import { referenceSiblings } from './declaration-references';
import ts from 'typescript';
import { distributionPackages } from '../workspaces';
import { buildState } from './build-state';
import { bundleLibrary } from './library-bundle';
import { declarationSpecifier } from './declaration-specifier';
import { collectEmbedded } from './embedded/collect';
import { buildGoWasm } from './go/wasm';

const root = resolve(import.meta.dir, '../../../..');
const packages = await distributionPackages(root);
const state = await buildState(root, packages, process.argv.includes('--clean'));
if (state.rebuild) {
  for (const item of packages) await $`rm -rf ${resolve(root, item.path, 'dist')}`.quiet();
}

exec(
  resolve(root, 'node_modules/.bin/tsc'),
  [
    '-b',
    ...packages.map((item) => item.path),
    ...(state.rebuild ? ['--force'] : []),
    '--emitDeclarationOnly',
  ],
  {
    cwd: root,
    stdio: 'inherit',
  },
);

async function rewriteDeclarations(directory: string): Promise<void> {
  for await (const name of new Bun.Glob('**/*.d.ts').scan({ cwd: directory, dot: true })) {
    const path = join(directory, name);
    const text = await Bun.file(path).text();
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const found: { start: number; end: number; specifier: string }[] = [];
    function visit(node: ts.Node): void {
      let specifier: ts.Node | undefined;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        specifier = node.moduleSpecifier;
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
        specifier = node.argument.literal;
      if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith('.')) {
        found.push({
          start: specifier.getStart(source) + 1,
          end: specifier.end - 1,
          specifier: specifier.text,
        });
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    const replacements = await Promise.all(
      found.map(async ({ start, end, specifier }) => ({
        start,
        end,
        value: await declarationSpecifier(specifier, path),
      })),
    );
    let output = text;
    for (const replacement of replacements.toReversed()) {
      output =
        output.slice(0, replacement.start) + replacement.value + output.slice(replacement.end);
    }
    if (output !== text) await Bun.write(path, output);
  }
}

for (const [index, item] of packages.entries()) {
  await rewriteDeclarations(resolve(root, item.path, 'dist'));
  if (item.name === 'tinfra')
    await referenceSiblings(item.entries.map((entry) => resolve(root, entry.output)));
  if (item.name === 'tinfra') await buildGoWasm(root, process.argv.includes('--clean'));
  // Independent of the bundle stamp: an asset-only change rebuilds no JavaScript.
  await collectEmbedded(resolve(root, item.path));
  if (!state.bundle(index)) continue;
  const entryPoints = item.name === 'tinfra' ? [] : item.entries;
  if (item.name === 'tinfra') await bundleLibrary(root, item);
  const bin = item.bin ?? [];
  for (const entry of [...entryPoints, ...bin]) {
    exec(
      'bun',
      [
        'build',
        entry.source,
        '--target=node',
        '--format=esm',
        '--packages=external',
        `--outfile=${entry.output}`,
      ],
      { cwd: root, stdio: 'inherit' },
    );
    if (bin.includes(entry)) await $`chmod 755 ${resolve(root, entry.output)}`.quiet();
  }
}
await state.finish();
