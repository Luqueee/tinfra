import { dirname, join, resolve } from 'node:path';

export async function declarationSpecifier(specifier: string, file: string): Promise<string> {
  const target = resolve(dirname(file), specifier);
  if (specifier.endsWith('.js')) {
    if (!(await Bun.file(`${target.slice(0, -3)}.d.ts`).exists()))
      throw new Error(`Cannot resolve declaration specifier ${specifier} in ${file}`);
    return specifier;
  }
  if (await Bun.file(`${target}.d.ts`).exists()) return `${specifier}.js`;
  if (await Bun.file(join(target, 'index.d.ts')).exists()) return `${specifier}/index.js`;
  throw new Error(`Cannot resolve declaration specifier ${specifier} in ${file}`);
}
