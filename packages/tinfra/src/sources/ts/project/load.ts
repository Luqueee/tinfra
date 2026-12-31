import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
export interface SourceProject {
  readonly root: string;
  readonly entry: ts.SourceFile;
  readonly files: readonly ts.SourceFile[];
  readonly checker: ts.TypeChecker;
}

function within(root: string, path: string): boolean {
  const child = relative(root, path);
  return (
    !isAbsolute(child) && !child.split(sep).some((part) => part === '..' || part === 'node_modules')
  );
}

function rootedPath(root: string, path: string): string | undefined {
  const absolute = resolve(root, path);
  if (!within(root, absolute)) return undefined;
  try {
    const canonical = realpathSync(absolute);
    return within(root, canonical) ? canonical : undefined;
  } catch {
    return undefined;
  }
}

function sourceHost(root: string, options: ts.CompilerOptions): ts.CompilerHost {
  const base = ts.createCompilerHost(options);
  const readFile = (name: string): string | undefined => {
    const path = rootedPath(root, name);
    if (!path) return undefined;
    return readFileSync(path, 'utf8');
  };
  return {
    ...base,
    getCurrentDirectory: () => root,
    fileExists: (name) => rootedPath(root, name) !== undefined && base.fileExists(name),
    directoryExists: (name) =>
      rootedPath(root, name) !== undefined && (base.directoryExists?.(name) ?? false),
    readFile,
    getSourceFile(name, languageVersion) {
      const text = readFile(name);
      return text === undefined
        ? undefined
        : ts.createSourceFile(name, text, languageVersion, true);
    },
  };
}

export function loadProject(
  input: { readonly root: string; readonly entry: string },
  error: (code: string, message: string) => Error,
): SourceProject {
  const root = realpathSync(input.root);
  const entryPath = rootedPath(root, input.entry);
  if (!entryPath) throw error('invalid_source_entry', 'Entry must exist inside the source root');
  const options: ts.CompilerOptions = {
    allowJs: true,
    noLib: true,
    noEmit: true,
    types: [],
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  };
  const program = ts.createProgram([entryPath], options, sourceHost(root, options));
  const entry = program.getSourceFile(entryPath);
  if (!entry) throw error('invalid_source_entry', 'Could not load the source entry');
  return { root, entry, files: program.getSourceFiles(), checker: program.getTypeChecker() };
}

export function declarationOf(
  checker: ts.TypeChecker,
  expression: ts.Node,
): ts.Declaration | undefined {
  const symbol = checker.getSymbolAtLocation(expression);
  const target =
    symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return target?.valueDeclaration;
}
