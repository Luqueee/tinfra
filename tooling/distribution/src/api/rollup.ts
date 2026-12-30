import { sep } from 'node:path';
import ts from 'typescript';

export interface Rollup {
  /** One block per exported name: its declaration, or the re-export of a name another package owns. */
  readonly exported: readonly string[];
  /** Package-local declarations the exported ones need but the entry does not export. */
  readonly referenced: readonly string[];
}

export const declarationOptions: ts.CompilerOptions = {
  noEmit: true,
  skipLibCheck: true,
  types: [],
  noLib: true,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ESNext,
};

/** The top-level statement a declaration belongs to (a variable declaration lives two levels down). */
export function statementOf(node: ts.Node): ts.Statement {
  let current = node;
  while (current.parent && !ts.isSourceFile(current.parent)) current = current.parent;
  if (!ts.isStatement(current)) throw new Error('Declaration outside a statement');
  return current;
}

function declarationText(statement: ts.Statement, context: Context): string {
  const source = statement.getSourceFile();
  let start = statement.getFullStart();
  let result = '';
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && context.aliases.has(node.text)) {
      const symbol = resolved(context.checker, context.checker.getSymbolAtLocation(node));
      const name = symbol && context.names.get(symbol);
      if (name && name !== node.text) {
        result += source.text.slice(start, node.getStart(source)) + name;
        start = node.end;
      }
    }
    ts.forEachChild(node, visit);
  };
  if (context.names.size) visit(statement);
  return (result + source.text.slice(start, statement.end)).trim();
}

function reexport(alias: ts.Symbol): string | undefined {
  const specifier = alias.declarations?.[0];
  if (!specifier || !ts.isExportSpecifier(specifier)) return undefined;
  const declaration = specifier.parent.parent;
  const from = declaration.moduleSpecifier;
  if (!from || !ts.isStringLiteral(from)) return undefined;
  const type = declaration.isTypeOnly || specifier.isTypeOnly ? 'type ' : '';
  const original = specifier.propertyName ? `${specifier.propertyName.text} as ` : '';
  return `export ${type}{ ${original}${specifier.name.text} } from '${from.text}';`;
}

export function resolved(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): ts.Symbol | undefined {
  return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

interface Context {
  readonly checker: ts.TypeChecker;
  readonly local: (node: ts.Node) => boolean;
  readonly names: ReadonlyMap<ts.Symbol, string>;
  readonly aliases: ReadonlySet<string>;
}

function exportedStatements(
  context: Context,
  module: ts.Symbol,
  entry: string,
): { statements: Map<ts.Statement, string>; outside: string[] } {
  const { checker, local } = context;
  const statements = new Map<ts.Statement, string>();
  const outside: string[] = [];
  const symbols = checker
    .getExportsOfModule(module)
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const include = (symbol: ts.Symbol, name: string): void => {
    const target = resolved(checker, symbol);
    const declarations = target?.declarations ?? [];
    if (!target || declarations.length === 0)
      throw new Error(`Unresolved export ${name} in ${entry}`);
    if (!declarations.every(local)) {
      outside.push(reexport(symbol) ?? `// ${name}: declared by another package`);
      return;
    }
    for (const declaration of declarations) {
      if (!ts.isSourceFile(declaration)) {
        const statement = statementOf(declaration);
        statements.set(statement, declarationText(statement, context));
        continue;
      }
      // A group, `import * as name`: its members by name, then the declaration of each.
      const members = checker
        .getExportsOfModule(target)
        .toSorted((a, b) => a.name.localeCompare(b.name));
      const list = members.map((item) => `${item.name}: ${resolved(checker, item)?.name}`);
      outside.push(`export * as ${name} { ${list.join(', ')} };`);
      for (const member of members) include(member, `${name}.${member.name}`);
    }
  };
  for (const symbol of symbols) include(symbol, symbol.name);
  return { statements, outside };
}

function referencedStatements(
  context: Context,
  exported: ReadonlyMap<ts.Statement, string>,
): Map<ts.Statement, string> {
  const { checker, local } = context;
  const referenced = new Map<ts.Statement, string>();
  const pending = [...exported.keys()];
  const reached = (own: ts.Statement, node: ts.Identifier): void => {
    const target = resolved(checker, checker.getSymbolAtLocation(node));
    for (const declaration of target?.declarations ?? []) {
      if (!local(declaration) || ts.isSourceFile(declaration)) continue;
      const statement = statementOf(declaration);
      const known = statement === own || exported.has(statement) || referenced.has(statement);
      if (known || ts.isImportDeclaration(statement)) continue;
      referenced.set(statement, declarationText(statement, context));
      pending.push(statement);
    }
  };
  const visit =
    (own: ts.Statement) =>
    (node: ts.Node): void => {
      if (ts.isIdentifier(node)) reached(own, node);
      ts.forEachChild(node, visit(own));
    };
  for (let statement = pending.shift(); statement; statement = pending.shift())
    ts.forEachChild(statement, visit(statement));
  return referenced;
}

const inSourceOrder = (a: ts.Statement, b: ts.Statement): number =>
  a.getSourceFile().fileName.localeCompare(b.getSourceFile().fileName) || a.pos - b.pos;

const ordered = (statements: ReadonlyMap<ts.Statement, string>): string[] =>
  [...statements.keys()]
    .toSorted(inSourceOrder)
    .map((statement) => statements.get(statement) ?? '');

/**
 * What an entry declaration file makes public: its exported declarations, plus the package-local
 * declarations they refer to. Files and statements nobody can reach through the entry are left out.
 */
export function rollup(packageRoot: string, entry: string): Rollup {
  const program = ts.createProgram([entry], declarationOptions);
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(entry);
  const module = file && checker.getSymbolAtLocation(file);
  if (!module) throw new Error(`Cannot read the declarations of ${entry}`);
  const local = (node: ts.Node): boolean => {
    const name = node.getSourceFile().fileName;
    return name.startsWith(`${packageRoot}${sep}`) && !name.includes(`${sep}node_modules${sep}`);
  };
  const names = new Map<ts.Symbol, string>();
  const aliases = new Set<string>();
  for (const symbol of checker.getExportsOfModule(module)) {
    const target = resolved(checker, symbol);
    if (target && target.name !== symbol.name) {
      names.set(target, symbol.name);
      aliases.add(target.name);
    }
  }
  const context = { checker, local, names, aliases };
  const { statements, outside } = exportedStatements(context, module, entry);
  return {
    exported: [...outside, ...ordered(statements)],
    referenced: ordered(referencedStatements(context, statements)),
  };
}
