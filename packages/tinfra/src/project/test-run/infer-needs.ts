import ts from 'typescript';

function fail(file: ts.SourceFile, node: ts.Node, reason: string): never {
  const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  throw new Error(`${file.fileName}:${line}: cannot infer test needs: ${reason}`);
}

function callbackNeeds(file: ts.SourceFile, callback: ts.Expression): string[] {
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))
    return fail(file, callback, 'callback must be an inline function');
  if (callback.parameters.length === 0) return [];
  const parameter = callback.parameters[0];
  if (!parameter || parameter.dotDotDotToken || !ts.isObjectBindingPattern(parameter.name))
    return fail(file, callback, 'callback parameter must be an object binding pattern');
  return parameter.name.elements.map((element) => {
    if (
      element.dotDotDotToken ||
      (element.propertyName && ts.isComputedPropertyName(element.propertyName))
    )
      return fail(file, element, 'rest and computed binding properties are unsupported');
    const name = element.propertyName ?? element.name;
    if (!ts.isIdentifier(name) && !ts.isStringLiteral(name))
      return fail(file, element, 'binding property must be an identifier or string');
    return name.text;
  });
}

function needsProperty(
  file: ts.SourceFile,
  property: ts.ObjectLiteralElementLike,
): string[] | undefined {
  if (
    ts.isSpreadAssignment(property) ||
    (property.name && ts.isComputedPropertyName(property.name))
  )
    return fail(file, property, 'spread or computed options may change needs');
  if (!property.name || (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name)))
    return undefined;
  if (property.name.text !== 'needs') return undefined;
  if (!ts.isPropertyAssignment(property) || !ts.isArrayLiteralExpression(property.initializer))
    return fail(file, property, 'needs must be a single literal string array');
  return property.initializer.elements.map((element) => {
    if (!ts.isStringLiteral(element))
      return fail(file, element, 'needs must contain only string literals');
    return element.text;
  });
}

function explicitNeeds(file: ts.SourceFile, options: ts.Expression): string[] {
  if (!ts.isObjectLiteralExpression(options))
    return fail(file, options, 'options must be an inline object with a literal needs array');
  let needs: string[] | undefined;
  for (const property of options.properties) {
    const found = needsProperty(file, property);
    if (!found) continue;
    if (needs) return fail(file, property, 'needs must be a single literal string array');
    needs = found;
  }
  if (!needs) return fail(file, options, 'options must include a literal needs array');
  return needs;
}

/** The adapter each runner subpath exports. */
const runnerExports: ReadonlyMap<string, string> = new Map([
  ['tinfra/node-test', 'nodeTest'],
  ['tinfra/vitest', 'vitest'],
  ['tinfra/bun', 'bunTest'],
]);

function runnerImports(
  statement: ts.Statement,
): { expected: string; imports: ts.NamedImports } | undefined {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
    return undefined;
  const module = statement.moduleSpecifier.text;
  const expected = runnerExports.get(module);
  const imports = statement.importClause?.namedBindings;
  if (!expected || !imports || !ts.isNamedImports(imports)) return undefined;
  return { expected, imports };
}

function importedRunners(file: ts.SourceFile): Set<string> {
  const runners = new Set<string>();
  for (const statement of file.statements) {
    const binding = runnerImports(statement);
    if (!binding) continue;
    for (const item of binding.imports.elements)
      if ((item.propertyName ?? item.name).text === binding.expected) runners.add(item.name.text);
  }
  return runners;
}

function managedDeclaration(
  declaration: ts.VariableDeclaration,
  runners: Set<string>,
): string | undefined {
  if (!ts.isIdentifier(declaration.name)) return undefined;
  const init = declaration.initializer;
  if (!init || !ts.isCallExpression(init)) return undefined;
  if (!managedInitializer(init, runners)) return undefined;
  return declaration.name.text;
}

function managedInitializer(init: ts.CallExpression, runners: Set<string>): boolean {
  const target = init.expression;
  if (!ts.isPropertyAccessExpression(target) || target.name.text !== 'test') return false;
  if (!ts.isIdentifier(target.expression) || init.arguments.length !== 1) return false;
  const runner = init.arguments[0];
  return !!runner && ts.isIdentifier(runner) && runners.has(runner.text);
}

function managedTests(file: ts.SourceFile, runners: Set<string>): Set<string> {
  const tests = new Set<string>();
  for (const statement of file.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const)
    )
      continue;
    for (const declaration of statement.declarationList.declarations) {
      const name = managedDeclaration(declaration, runners);
      if (name) tests.add(name);
    }
  }
  return tests;
}

function checkBinding(file: ts.SourceFile, tests: Set<string>, binding: ts.BindingName): void {
  if (ts.isIdentifier(binding)) {
    if (tests.has(binding.text))
      fail(file, binding, `shadowed test identifier ${binding.text} is unsupported`);
    return;
  }
  for (const element of binding.elements)
    if (ts.isBindingElement(element)) checkBinding(file, tests, element.name);
}

function checkShadow(file: ts.SourceFile, tests: Set<string>, node: ts.Node): void {
  if (!ts.isVariableDeclaration(node) && !ts.isParameter(node) && !ts.isFunctionDeclaration(node))
    return;
  if (!node.name || (ts.isVariableDeclaration(node) && node.parent.parent.parent === file)) return;
  checkBinding(file, tests, node.name);
}

function managedRegistration(target: ts.Expression, tests: Set<string>, runners: Set<string>) {
  if (ts.isIdentifier(target)) return tests.has(target.text);
  return ts.isCallExpression(target) && managedInitializer(target, runners);
}

function managedCall(
  file: ts.SourceFile,
  tests: Set<string>,
  runners: Set<string>,
  node: ts.CallExpression,
): boolean {
  const target = node.expression;
  if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target))
    return managedRegistration(target, tests, runners);
  if (!managedRegistration(target.expression, tests, runners)) return false;
  if (
    ts.isPropertyAccessExpression(target) &&
    (target.name.text === 'only' || target.name.text === 'skip')
  )
    return true;
  return fail(file, node, 'only direct calls and .only/.skip are supported');
}

function standaloneUse(callback: ts.Expression): boolean {
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return false;
  const parameter = callback.parameters[0];
  if (!parameter || !ts.isObjectBindingPattern(parameter.name)) return false;
  const elements = parameter.name.elements;
  if (elements.length !== 1) return false;
  const element = elements[0];
  return (
    !!element &&
    !element.dotDotDotToken &&
    !element.propertyName &&
    ts.isIdentifier(element.name) &&
    element.name.text === 'use'
  );
}

type Edit = { pos: number; text: string };

function collectCall(
  file: ts.SourceFile,
  node: ts.CallExpression,
  needs: Set<string>,
  edits: Edit[],
): void {
  const skipped =
    ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'skip';
  const [, declaration] = node.arguments;
  if (!declaration) return fail(file, node, 'missing callback or options');
  if (node.arguments.length === 3) {
    const explicit = explicitNeeds(file, declaration);
    if (!skipped) explicit.forEach((name) => needs.add(name));
    return;
  }
  if (node.arguments.length !== 2)
    return fail(file, node, 'expected a title, optional options, and callback');
  if (standaloneUse(declaration)) return;
  const inferred = callbackNeeds(file, declaration);
  if (!skipped) inferred.forEach((name) => needs.add(name));
  edits.push({ pos: declaration.getStart(file), text: `{ needs: ${JSON.stringify(inferred)} }, ` });
}

/** Analyze direct Tinfra test registrations without executing the test file. */
export function inferNeeds(
  source: string,
  fileName: string,
): { needs: readonly string[]; code: string } {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const runners = importedRunners(file);
  const tests = managedTests(file, runners);
  const needs = new Set<string>();
  const edits: Edit[] = [];
  function visit(node: ts.Node): void {
    checkShadow(file, tests, node);
    if (ts.isCallExpression(node) && managedCall(file, tests, runners, node))
      collectCall(file, node, needs, edits);
    ts.forEachChild(node, visit);
  }
  visit(file);
  let code = source;
  for (const edit of edits.toSorted((a, b) => b.pos - a.pos))
    code = code.slice(0, edit.pos) + edit.text + code.slice(edit.pos);
  return { needs: [...needs], code };
}
