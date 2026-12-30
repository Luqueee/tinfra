import { join } from 'node:path';
import ts from 'typescript';

export interface Failure {
  readonly file: string;
  readonly resolution: 'Bundler' | 'NodeNext';
  readonly code: number;
  readonly message: string;
  /** The failing line of the consumer, when the error has one. */
  readonly line: string;
}

const resolutions = [
  ['Bundler', ts.ModuleResolutionKind.Bundler, ts.ModuleKind.ESNext],
  ['NodeNext', ts.ModuleResolutionKind.NodeNext, ts.ModuleKind.NodeNext],
] as const;

/** What a consumer exports has a name to prove, so an export typed `never` or `any` proves nothing. */
function unproven(program: ts.Program, file: ts.SourceFile): ts.Diagnostic[] {
  const checker = program.getTypeChecker();
  return file.statements
    .flatMap((node) =>
      ts.isVariableStatement(node) &&
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
        ? node.declarationList.declarations
        : [],
    )
    .filter(
      ({ name }) => checker.getTypeAtLocation(name).flags & (ts.TypeFlags.Never | ts.TypeFlags.Any),
    )
    .map((node) => ({
      file,
      start: node.getStart(),
      length: node.getWidth(),
      category: ts.DiagnosticCategory.Error,
      code: 0,
      messageText: `Proves nothing: it is \`${checker.typeToString(checker.getTypeAtLocation(node.name))}\``,
    }));
}

export function options(
  moduleResolution: ts.ModuleResolutionKind,
  module: ts.ModuleKind,
): ts.CompilerOptions {
  return {
    declaration: true,
    emitDeclarationOnly: true,
    strict: true,
    // The published declarations have to type check, their references included.
    skipLibCheck: false,
    target: ts.ScriptTarget.ES2023,
    // Both are installed: the bun runner's declarations need Bun's.
    types: ['node', 'bun'],
    module,
    moduleResolution,
  };
}

/** Parsed files are kept while their text is the same: the dependencies never change between runs. */
export class Compiler {
  private readonly parsed = new Map<string, ts.SourceFile>();

  constructor(private readonly directory: string) {}

  program(files: readonly string[], compilerOptions: ts.CompilerOptions): ts.Program {
    const host = ts.createCompilerHost(compilerOptions, true);
    const parse = host.getSourceFile.bind(host);
    host.getCurrentDirectory = () => this.directory;
    host.getSourceFile = (file, version, onError) => {
      const cached = this.parsed.get(file);
      if (cached && cached.text === ts.sys.readFile(file)) return cached;
      const source = parse(file, version, onError);
      if (source) this.parsed.set(file, source);
      return source;
    };
    return ts.createProgram(
      files.map((file) => join(this.directory, file)),
      compilerOptions,
      host,
    );
  }

  private check(
    file: string,
    [resolution, moduleResolution, module]: (typeof resolutions)[number],
  ): Failure[] {
    const program = this.program([file], options(moduleResolution, module));
    const own = program.getSourceFile(join(this.directory, file));
    const unnamed = own ? unproven(program, own) : [];
    return [...ts.getPreEmitDiagnostics(program), ...unnamed].map((diagnostic): Failure => {
      const { file: source, start = 0 } = diagnostic;
      const at = source?.getLineAndCharacterOfPosition(start).line;
      return {
        file,
        resolution,
        code: diagnostic.code,
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
        line: at === undefined ? '' : (source?.text.split('\n')[at] ?? ''),
      };
    });
  }

  /** One program per consumer, so a type is only nameable through what that consumer loads. */
  failures(consumers: readonly string[]): Failure[] {
    return resolutions.flatMap((resolution) =>
      consumers.flatMap((file) => this.check(file, resolution)),
    );
  }
}
