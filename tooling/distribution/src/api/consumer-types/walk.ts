import ts from 'typescript';

const depth = 4;
const helpers = [
  // Two patterns, because each one alone gives `never` for some generics: `never` parameters
  // instantiate with the constraints, and inferred ones accept what those cannot, such as
  // `<S>(schema: S) => Client<S>` when `Client` is invariant in `S`.
  `declare function ret<F>(call: F): F extends (...args: never) => infer R
  ? Awaited<R>
  : F extends (...args: infer _) => infer R ? Awaited<R> : never;`,
  'declare function make<F>(create: F): F extends abstract new (...args: never[]) => infer R ? R : never;',
];
const ownFile = /\/node_modules\/(?:tinfra|@tinfra\/[^/]+)\//;
const empty = ts.TypeFlags.VoidLike | ts.TypeFlags.Never;

interface Walk {
  readonly checker: ts.TypeChecker;
  readonly seen: Set<ts.Symbol | ts.Type>;
  readonly lines: string[];
}

const exportValue = (walk: Walk, expression: string): void => {
  walk.lines.push(`export const v${walk.lines.length} = ${expression};`);
};

/** Only members this repository declares: `Error.stack` or `Promise.then` say nothing about us. */
function ownMembers(walk: Walk, type: ts.Type): ts.Symbol[] {
  return walk.checker
    .getPropertiesOfType(type)
    .filter(
      (member) =>
        /^[A-Za-z_$][\w$]*$/.test(member.name) &&
        member.name !== 'prototype' &&
        member.declarations?.some((node) => ownFile.test(node.getSourceFile().fileName)),
    );
}

function visitMembers(walk: Walk, expression: string, type: ts.Type, level: number): void {
  for (const member of ownMembers(walk, type))
    visit(walk, `${expression}.${member.name}`, walk.checker.getTypeOfSymbol(member), level + 1);
}

/** What calling or constructing gives: the result itself and its members. */
function visitResult(walk: Walk, call: string, signature: ts.Signature, level: number): void {
  const result = walk.checker.getReturnTypeOfSignature(signature);
  const awaited = walk.checker.getAwaitedType(result) ?? result;
  if (!(awaited.flags & empty)) exportValue(walk, call);
  visitMembers(walk, call, awaited, level);
}

/** Exports what a consumer can infer from `expression`: its value, what calling it gives, its members. */
function visit(walk: Walk, expression: string, type: ts.Type, level: number): void {
  const present = walk.checker.getNonNullableType(type);
  const value = present === type ? expression : `${expression}!`;
  // TypeScript infers from the last signature of an overloaded function, and so does `ret`.
  const call = present.getCallSignatures().at(-1);
  const construct = present.getConstructSignatures().at(-1);
  // A function by itself is `typeof import(…).name`, which can always be written.
  if (!call && !construct && !(present.flags & empty)) exportValue(walk, value);
  // Once per declaration: `Tinfra<A>` and `Tinfra<B>` have the same members to name.
  const declared = present.symbol ?? present;
  if (level === depth || walk.seen.has(declared)) return;
  walk.seen.add(declared);
  if (call) visitResult(walk, `ret(${value})`, call, level);
  if (construct) visitResult(walk, `make(${value})`, construct, level);
  visitMembers(walk, value, present, level);
}

/** A consumer module that exports a value for every function and group member of one entry. */
export function consumerOf(checker: ts.TypeChecker, specifier: string, module: ts.Symbol): string {
  const walk: Walk = { checker, seen: new Set(), lines: [] };
  for (const symbol of checker.getExportsOfModule(module)) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    if (target.flags & ts.SymbolFlags.Value)
      visit(walk, `entry.${symbol.name}`, checker.getTypeOfSymbol(target), 0);
  }
  return [`import * as entry from '${specifier}';`, ...helpers, ...walk.lines, ''].join('\n');
}
