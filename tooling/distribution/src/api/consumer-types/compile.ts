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

export function options(
  moduleResolution: ts.ModuleResolutionKind,
  module: ts.ModuleKind,
  skipLibCheck = false,
): ts.CompilerOptions {
  return {
    declaration: true,
    emitDeclarationOnly: true,
    strict: true,
    // Off by default: the published declarations have to type check, their references included.
    skipLibCheck,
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

  /** A prototype cannot type check the declarations: it deletes files that others still import. */
  constructor(
    private readonly directory: string,
    private readonly skipLibCheck = false,
  ) {}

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
    const program = this.program([file], options(moduleResolution, module, this.skipLibCheck));
    return ts.getPreEmitDiagnostics(program).map((diagnostic): Failure => {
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

  /** Whether any consumer fails, compiling `first` before the rest and stopping at one failure. */
  firstFailure(consumers: readonly string[], first: string): Failure | undefined {
    const ordered = [first, ...consumers.filter((file) => file !== first)];
    for (const resolution of resolutions)
      for (const file of ordered) {
        const [failure] = this.check(file, resolution);
        if (failure) return failure;
      }
    return undefined;
  }
}
