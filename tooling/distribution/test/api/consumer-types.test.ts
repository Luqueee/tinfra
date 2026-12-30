import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import ts from 'typescript';
import { Compiler, options } from '../../src/api/consumer-types/compile';
import { consumerOf } from '../../src/api/consumer-types/walk';
import { createTempDirectory } from '../../src/process';

/** `Client` is invariant in `S`, as the typed database client is in its schema. */
const entry = `
export interface Client<S> { readonly get: (schema: S) => S; }
interface Hidden { readonly secret: string; }
export declare const client: <S extends Record<string, string>>(schema: S) => Promise<Client<S>>;
export declare function hidden(): Hidden;
export declare function empty<T extends string>(value: T): T extends number ? T : never;
export {};
`;

async function failuresOfEntry(directory: string): Promise<string[]> {
  const installed = join(directory, 'node_modules/tinfra');
  await Bun.write(join(installed, 'package.json'), '{ "name": "tinfra", "types": "index.d.ts" }');
  await Bun.write(join(installed, 'index.d.ts'), entry);
  await symlink(join(process.cwd(), 'node_modules/@types'), join(directory, 'node_modules/@types'));
  await Bun.write(join(directory, 'probe.ts'), "import type * as e from 'tinfra';");
  const compiler = new Compiler(directory);
  const program = compiler.program(
    ['probe.ts'],
    options(ts.ModuleResolutionKind.NodeNext, ts.ModuleKind.NodeNext),
  );
  const statement = program.getSourceFile(join(directory, 'probe.ts'))?.statements[0];
  const checker = program.getTypeChecker();
  const module =
    statement &&
    ts.isImportDeclaration(statement) &&
    checker.getSymbolAtLocation(statement.moduleSpecifier);
  if (!module) throw new Error('The fixture entry does not resolve');
  await Bun.write(join(directory, 'consumer-tinfra.ts'), consumerOf(checker, 'tinfra', module));
  return compiler
    .failures(['consumer-tinfra.ts'])
    .map(({ resolution, line, message }) => `${resolution} ${line} ${message}`);
}

test('fails for a type no entry exports and for a result that is never, and for nothing else', async () => {
  const directory = await createTempDirectory('tinfra-consumer-types-test-');
  try {
    const failures = await failuresOfEntry(directory);
    // Both resolutions, two failures each: `client` and `client(…).get` are proven.
    expect(failures).toHaveLength(4);
    for (const resolution of ['Bundler', 'NodeNext']) {
      const own = failures.filter((failure) => failure.startsWith(resolution)).join('\n');
      expect(own).toMatch(/ret\(entry\.hidden\);.*'Hidden'.*cannot be named/);
      expect(own).toMatch(/ret\(entry\.empty\);.*it is `never`/);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
