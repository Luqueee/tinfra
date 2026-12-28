import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

function suffix(path: string) {
  if (existsSync(`${path}.ts`)) return '.ts';
  return existsSync(path) && statSync(path).isDirectory() ? '/index.ts' : '';
}

// Node strips types itself but does not resolve the extensionless imports of the sources.
registerHooks({
  resolve(specifier, context, next) {
    const { parentURL } = context;
    if (!specifier.startsWith('.') || parentURL === undefined) return next(specifier, context);
    return next(specifier + suffix(fileURLToPath(new URL(specifier, parentURL))), context);
  },
});
