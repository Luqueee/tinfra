import { join, relative } from 'node:path';
import ts from 'typescript';
import type { Compiler } from './compile';
import { options } from './compile';

export interface Declaration {
  readonly file: string;
  /** What its own file calls it, which is what an error names. */
  readonly local: string;
  /** What its own file exports it as, which is what an entry re-exports. */
  readonly exported: string;
  /** The members of a value that a group of the same name extends. */
  readonly members: readonly string[];
}

/** Where each name the installed packages export is declared, by today's name for it. */
export class Declarations {
  private readonly names = new Map<string, Declaration>();
  private readonly today = new Set<string>();

  /** Reads what today's entries export first, so their declaration wins, then anything exported. */
  constructor(
    private readonly directory: string,
    compiler: Compiler,
    packages: readonly string[],
    today: readonly string[],
  ) {
    const all = packages.flatMap((name) =>
      ts.sys.readDirectory(join(directory, 'node_modules', name, 'dist'), ['.d.ts']),
    );
    const program = compiler.program(
      all.map((file) => relative(directory, file)),
      options(ts.ModuleResolutionKind.NodeNext, ts.ModuleKind.NodeNext),
    );
    const checker = program.getTypeChecker();
    for (const file of [...today, ...all]) {
      const source = program.getSourceFile(file);
      const module = source && checker.getSymbolAtLocation(source);
      for (const symbol of module ? checker.getExportsOfModule(module) : []) {
        if (today.includes(file)) this.today.add(symbol.name);
        this.record(checker, symbol);
      }
    }
  }

  private record(checker: ts.TypeChecker, symbol: ts.Symbol): void {
    if (this.names.has(symbol.name)) return;
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const source = target.declarations?.[0]?.getSourceFile();
    if (!source) return;
    const own = checker.getSymbolAtLocation(source);
    const exported = (own ? checker.getExportsOfModule(own) : []).find(
      (item) =>
        (item.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(item) : item) === target,
    );
    const members = checker
      .getTypeOfSymbol(target)
      .getProperties()
      .map((member) => member.name);
    this.names.set(symbol.name, {
      file: source.fileName,
      local: target.name,
      exported: exported?.name ?? symbol.name,
      members,
    });
  }

  get(name: string): Declaration | undefined {
    return this.names.get(name);
  }

  entries(): Iterable<[string, Declaration]> {
    return this.names;
  }

  rename(before: string, after: string): void {
    const declaration = this.names.get(before);
    if (declaration && !this.names.has(after)) this.names.set(after, declaration);
  }

  exportedToday(name: string): boolean {
    return this.today.has(name);
  }

  /**
   * The exported name behind what an error calls `local`, declared under `path`: several modules
   * declare a `Ready`, and only the one under the path is the one that cannot be written.
   */
  nameOf(local: string, path: string | undefined): string {
    if (!path) return local;
    const under = join(this.directory, path);
    const match = [...this.names].find(
      ([, declaration]) => declaration.local === local && declaration.file.startsWith(under),
    );
    return match?.[0] ?? local;
  }
}
