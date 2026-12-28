import { readFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { componentError } from '../errors';
import type { ComponentManifest } from '../model';
import { attempt } from './run';

/** Packages that Bun reports as built in although Node needs them installed. */
const bunShims = new Set(['ws', 'undici']);

function literal(node: ts.Node | undefined) {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

/** `null` for a non-literal `import()`, undefined when the node imports nothing. */
function specifierOf(node: ts.Node): string | null | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return literal(node.moduleSpecifier);
  if (!ts.isCallExpression(node)) return undefined;
  const [argument] = node.arguments;
  if (node.expression.kind === ts.SyntaxKind.ImportKeyword) return literal(argument) ?? null;
  const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
  return isRequire ? literal(argument) : undefined;
}

function specifiers(name: string, source: string) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const found: (string | null)[] = [];
  // An explicit stack: minified code nests deeper than the call stack allows.
  const pending: ts.Node[] = [file];
  const push = (child: ts.Node) => {
    pending.push(child);
  };
  for (let node = pending.pop(); node; node = pending.pop()) {
    const specifier = specifierOf(node);
    if (specifier !== undefined) found.push(specifier);
    ts.forEachChild(node, push);
  }
  return found;
}

/** Specifiers come from file content: drop URL credentials, queries and inline data. */
function redact(specifier: string) {
  if (specifier.startsWith('data:')) return 'data:…';
  const clean = specifier.includes(':')
    ? specifier.replace(/[?#].*$/s, '').replace(/\/\/[^/]*@/, '//')
    : specifier;
  return clean.slice(0, 200);
}

function allowed(
  specifier: string,
  file: string,
  manifest: ComponentManifest,
  files: ReadonlySet<string>,
) {
  if (specifier === 'bun' || specifier.startsWith('bun:'))
    return manifest.runtimes?.join() === 'bun';
  if (/^\.\.?(\/|$)/.test(specifier)) return files.has(posix.join(posix.dirname(file), specifier));
  return !bunShims.has(specifier) && isBuiltin(specifier);
}

/** Rejects every static import that the component's own files and the runtime cannot satisfy. */
async function checkImports(
  manifest: ComponentManifest,
  read: (path: string) => Promise<string>,
): Promise<void> {
  const files = new Set(manifest.files.map((file) => file.path));
  for (const file of files) {
    if (!/\.[cm]?js$/.test(file)) continue;
    const details = { component: manifest.id, file };
    for (const specifier of specifiers(file, await read(file))) {
      if (specifier === null)
        throw componentError(
          'import-undeclared',
          'Non-literal import() cannot be checked',
          details,
        );
      if (!allowed(specifier, file, manifest, files))
        throw componentError(
          'import-undeclared',
          `Undeclared import "${redact(specifier)}"`,
          details,
        );
    }
  }
}

/** Checks the imports of the files below `directory`. */
export function checkScripts(directory: string, manifest: ComponentManifest) {
  return attempt(
    { code: 'file-mismatch', reason: 'Cannot check the imports', component: manifest.id },
    () => checkImports(manifest, (path) => readFile(join(directory, 'files', path), 'utf8')),
  );
}
