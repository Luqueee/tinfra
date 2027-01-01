import { join, resolve } from 'node:path';
import ts from 'typescript';

/** The compiler options of this repository, for code that imports its sources. */
export function repositoryOptions(): ts.CompilerOptions {
  const config: unknown = ts.readConfigFile(resolve('tsconfig.base.json'), (path) =>
    ts.sys.readFile(path),
  ).config;
  if (typeof config !== 'object' || config === null || !('compilerOptions' in config))
    throw new Error('tsconfig.base.json has no compilerOptions');
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, resolve('.'));
  return { ...options, noEmit: true, types: ['node'], typeRoots: [resolve('node_modules/@types')] };
}

/** An editor on `use.ts` in `cwd`: what it offers at each `/*name*\/` marker, and what it rejects. */
export function editor(cwd: string, code: string, options: ts.CompilerOptions) {
  const file = join(cwd, 'use.ts');
  let version = 0;
  const service = ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => options,
    getScriptFileNames: () => [file],
    getScriptVersion: (name) =>
      name === file ? '0' : `${ts.sys.getModifiedTime?.(name)?.getTime()}.${version}`,
    getProjectVersion: () => String(version),
    getScriptSnapshot: (name) => {
      const text = name === file ? code : ts.sys.readFile(name);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => cwd,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
  });
  return {
    offered: (marker: string) => {
      version += 1;
      const at = code.indexOf(`/*${marker}*/`);
      const found = service.getCompletionsAtPosition(file, at, {});
      return (found?.entries ?? [])
        .filter((entry) => entry.kind !== ts.ScriptElementKind.warning)
        .map((entry) => entry.name)
        .toSorted();
    },
    errors: () => {
      version += 1;
      const program = service.getProgram();
      if (!program) throw new Error('The language service has no program');
      return ts
        .getPreEmitDiagnostics(program)
        .map((found) => ts.flattenDiagnosticMessageText(found.messageText, '\n'));
    },
  };
}
