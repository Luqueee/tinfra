// Lets Node run the TypeScript sources in a child process. Bun needs none of it and ignores it.
import { readFileSync } from 'node:fs';
import module from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2024 };

module.registerHooks?.({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.'))
      for (const suffix of ['.ts', '/index.ts'])
        try {
          return next(specifier + suffix, context);
        } catch {
          // The specifier names the file itself.
        }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts') || url.includes('/node_modules/')) return next(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: options });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
