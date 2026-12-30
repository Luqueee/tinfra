import { dirname, relative } from 'node:path';

/**
 * Makes every entry load the types of the domain entries. Without it, a `declaration: true` consumer of
 * one entry cannot name a type that another entry owns, and `declare module 'tinfra/codegen'` fails
 * in a program that only imports `tinfra`.
 */
export async function referenceSiblings(outputs: readonly string[]): Promise<void> {
  const entries = outputs.map((output) => output.replace(/\.js$/, '.d.ts'));
  // Nothing references a runner: each brings the types of its own test framework.
  const siblings = entries.filter((entry) => !entry.includes('/runners/'));
  for (const entry of entries) {
    const text = await Bun.file(entry).text();
    if (text.startsWith('/// <reference path=')) continue;
    const references = siblings
      .filter((sibling) => sibling !== entry)
      .map((sibling) => {
        const path = relative(dirname(entry), sibling);
        return `/// <reference path="${path.startsWith('.') ? path : `./${path}`}" />\n`;
      });
    await Bun.write(entry, references.join('') + text);
  }
}
