import { sep } from 'node:path';
import ts from 'typescript';
import type { PublicEntry } from '../entries';
import { declarationOptions, resolved, statementOf } from '../rollup';

const effectName = (name: string): boolean => /^(effect|@effect\/[^/]+)(\/|$)/.test(name);

/** A statement the public declarations reach, or the Effect name that ends the walk. */
type Step =
  | { readonly name: string; readonly statement: ts.Statement }
  | { readonly effect: string };

interface Walk {
  readonly checker: ts.TypeChecker;
  readonly local: (file: string) => boolean;
  readonly steps: Map<ts.Statement, Step[]>;
}

function importedFrom(declaration: ts.Declaration): string | undefined {
  let node: ts.Node = declaration;
  while (node.parent && !ts.isImportDeclaration(node) && !ts.isExportDeclaration(node))
    node = node.parent;
  const from =
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier : undefined;
  return from && ts.isStringLiteral(from) ? from.text : undefined;
}

/** `declare global` in a dependency decorates `Error` and friends; naming them is not naming it. */
function inGlobalAugmentation(node: ts.Node): boolean {
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent)
    if (ts.isModuleDeclaration(current) && current.flags & ts.NodeFlags.GlobalAugmentation)
      return true;
  return false;
}

function symbolSteps(walk: Walk, symbol: ts.Symbol | undefined, name: string): Step[] {
  if (!symbol) return [];
  if (symbol.flags & ts.SymbolFlags.Alias) {
    const from = symbol.declarations?.map(importedFrom).find((text) => text && effectName(text));
    if (from) return [{ effect: `${name} from '${from}'` }];
  }
  const target = resolved(walk.checker, symbol);
  const declarations = target?.declarations?.filter((node) => !inGlobalAugmentation(node)) ?? [];
  return declarations.flatMap((declaration): Step[] => {
    const file = declaration.getSourceFile().fileName;
    if (/\/node_modules\/(effect|@effect\/[^/]+)\//.test(file))
      return [{ effect: `${name} of ${file.slice(file.lastIndexOf('/node_modules/') + 14)}` }];
    if (!walk.local(file)) return [];
    // `import * as group`: the name reaches every member of the module.
    if (target && ts.isSourceFile(declaration))
      return walk.checker
        .getExportsOfModule(target)
        .flatMap((member) => symbolSteps(walk, member, `${name}.${member.name}`));
    return [{ name, statement: statementOf(declaration) }];
  });
}

/** `import('x')` in a type: its qualified name is an identifier, the bare form is the module. */
function importTypeSteps(walk: Walk, node: ts.ImportTypeNode): Step[] {
  const literal = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
  if (!literal || !ts.isStringLiteral(literal)) return [];
  if (effectName(literal.text)) return [{ effect: `import('${literal.text}')` }];
  if (node.qualifier) return [];
  const module = walk.checker.getSymbolAtLocation(literal);
  return module
    ? walk.checker
        .getExportsOfModule(module)
        .flatMap((symbol) => symbolSteps(walk, symbol, symbol.name))
    : [];
}

function stepsOf(walk: Walk, statement: ts.Statement): Step[] {
  const known = walk.steps.get(statement);
  if (known) return known;
  const steps: Step[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportTypeNode(node)) steps.push(...importTypeSteps(walk, node));
    if (ts.isIdentifier(node))
      steps.push(...symbolSteps(walk, walk.checker.getSymbolAtLocation(node), node.text));
    ts.forEachChild(node, visit);
  };
  visit(statement);
  walk.steps.set(statement, steps);
  return steps;
}

/** Breadth first, so the reported path is a shortest one. */
function pathToEffect(walk: Walk, start: readonly Step[]): string[] | undefined {
  const seen = new Set<ts.Statement>();
  const pending = start.map((step) => ({ step, path: [] as string[] }));
  for (const { step, path } of pending) {
    if ('effect' in step) return [...path, step.effect];
    if (seen.has(step.statement)) continue;
    seen.add(step.statement);
    const file = step.statement.getSourceFile().fileName;
    for (const next of stepsOf(walk, step.statement))
      pending.push({ step: next, path: [...path, `${step.name} (${file})`] });
  }
  return undefined;
}

/**
 * Follows the built declarations of every public export, inferred types included, across files and
 * workspace packages. A package of this repository is walked; any other dependency ends the walk.
 */
export function effectLeaks(root: string, entries: readonly PublicEntry[]): string[] {
  const program = ts.createProgram(
    entries.map((entry) => entry.types),
    declarationOptions,
  );
  const walk: Walk = {
    checker: program.getTypeChecker(),
    local: (file) => file.startsWith(`${root}${sep}`) && !file.includes('/node_modules/'),
    steps: new Map(),
  };
  return entries.flatMap(({ name, types }) => {
    const source = program.getSourceFile(types);
    const module = source && walk.checker.getSymbolAtLocation(source);
    if (!module) throw new Error(`Cannot read the declarations of ${name}`);
    return walk.checker.getExportsOfModule(module).flatMap((symbol) => {
      const path = pathToEffect(walk, symbolSteps(walk, symbol, symbol.name));
      return path
        ? [
            `${name}: \`${symbol.name}\` reaches Effect. Write the public type in plain TypeScript. Path: ${path.join(' -> ').replaceAll(`${root}${sep}`, '')}`,
          ]
        : [];
    });
  });
}
