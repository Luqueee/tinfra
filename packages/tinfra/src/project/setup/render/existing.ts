import type { Pieces } from './pieces';
import { importLines } from './pieces';

/** Names of the bindings an existing configuration already declares. */
export function boundNames(text: string): Set<string> {
  return new Set([...text.matchAll(/\.bind\(\s*['"]([^'"]+)['"]/g)].map((match) => match[1] ?? ''));
}

function skipComment(text: string, index: number): number {
  const block = text[index + 1] === '*';
  const end = text.indexOf(block ? '*/' : '\n', index);
  if (end < 0) return block ? -1 : text.length;
  return block ? end + 2 : end;
}

function skipString(text: string, index: number): number {
  for (let at = index + 1; at < text.length; at += 1) {
    if (text[at] === '\\') at += 1;
    else if (text[at] === text[index]) return at + 1;
  }
  return -1;
}

/** The index after the string, template or comment that starts at `index`, -1 if it never ends, or `index` if none starts there. */
function skipTrivia(text: string, index: number): number {
  const char = text[index] ?? '';
  if (char === '/' && ['/', '*'].includes(text[index + 1] ?? '')) return skipComment(text, index);
  return '\'"`'.includes(char) ? skipString(text, index) : index;
}

/** The index of the `;` that ends the chain that starts at `from`. */
function chainEnd(text: string, from: number): number | undefined {
  let depth = 0;
  let index = from;
  while (index < text.length) {
    const after = skipTrivia(text, index);
    if (after < 0) return undefined;
    if (after > index) {
      index = after;
      continue;
    }
    const char = text[index] ?? '';
    depth += '([{'.includes(char) ? 1 : ')]}'.includes(char) ? -1 : 0;
    if (char === ';' && depth === 0) return index;
    index += 1;
  }
  return undefined;
}

/** Imports that are not there yet, as lines. */
function newImports(text: string, parts: Pieces): string[] {
  const have = (module: string, name: string) => {
    // Any tinfra entry that already gives the name will do: a second import of it cannot compile.
    const from = module.startsWith('tinfra') ? 'tinfra(?:/[\\w-]+)?' : module;
    return new RegExp(
      `import\\s+(?:type\\s+)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"]${from}['"]`,
    ).test(text);
  };
  const missing = new Map(
    [...parts.imports].map(([module, names]) => [
      module,
      names.filter((name) => !have(module, name)),
    ]),
  );
  return importLines(missing);
}

/** Puts lines after the last import of the file, or at its top when it has none. */
export function insertTop(text: string, lines: readonly string[]): string {
  const top = lines.join('\n');
  if (top === '') return text;
  const last = [...text.matchAll(/^import[\s\S]*?from\s*['"][^'"]+['"];?[ \t]*$/gm)].at(-1);
  const at = last ? last.index + last[0].length : 0;
  return at === 0 ? `${top}\n\n${text}` : `${text.slice(0, at)}\n${top}${text.slice(at)}`;
}

/**
 * Appends lines to the chain of an existing configuration (`export default tinfra...;` or
 * `const x = tinfra...;`). Returns undefined when the file does not hold a chain that can be extended.
 */
export function appendToChain(text: string, additions: readonly string[]): string | undefined {
  const start = /^(?:export default tinfra|const\s+\w+\s*=\s*tinfra)\b/m.exec(text);
  const end = start ? chainEnd(text, start.index) : undefined;
  if (end === undefined) return undefined;
  if (additions.length === 0) return text;
  return `${text.slice(0, end).trimEnd()}\n${additions.join('\n')}${text.slice(end)}`;
}

/**
 * Adds a manifest's bindings to the chain of an existing configuration, with the imports and the
 * helper they need, and leaves everything else as it was. Returns undefined when the file does not
 * hold a chain this can extend.
 */
export function extend(text: string, parts: Pieces): string | undefined {
  const use = parts.use && !/\.use\(\s*docker\(/.test(text) ? [parts.use] : [];
  const chain = appendToChain(text, [...use, ...parts.binds.map((bind) => bind.text)]);
  if (chain === undefined) return undefined;
  const helper = parts.helper && !/\bconst required\b/.test(chain) ? [parts.helper] : [];
  return insertTop(chain, [...newImports(chain, parts), ...helper]);
}

/** What to add by hand when the file cannot be extended. */
export function snippet(parts: Pieces): string {
  return [
    importLines(parts.imports).join('\n'),
    ...(parts.helper ? [parts.helper] : []),
    [
      '// at the end of the chain that is exported:',
      ...(parts.use ? [parts.use] : []),
      ...parts.binds.map((bind) => bind.text),
    ].join('\n'),
  ].join('\n\n');
}
