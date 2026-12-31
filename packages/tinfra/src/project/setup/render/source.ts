const reserved = new Set([
  'class',
  'default',
  'new',
  'delete',
  'function',
  'var',
  'let',
  'const',
  'in',
  'of',
  'if',
  'for',
  'do',
  'void',
  'this',
  'null',
  'true',
  'false',
  'return',
  'switch',
  'case',
  'try',
  'catch',
  'with',
  'while',
  'else',
  'export',
  'import',
  'typeof',
  'enum',
  'super',
  'static',
  'yield',
  'await',
]);

/** A string literal: single quotes, with everything that could end it or break the line escaped. */
export function quote(text: string): string {
  const escaped = Array.from(text, (char) => {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\\' || char === "'") return `\\${char}`;
    const control = code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029;
    return control ? `\\u${code.toString(16).padStart(4, '0')}` : char;
  }).join('');
  return `'${escaped}'`;
}

/** An object key: bare when it is an identifier, quoted otherwise. */
export function key(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : quote(name);
}

/** The variable that holds a binding in a factory: its name in camelCase, safe from reserved words. */
export function identifier(name: string): string {
  const camel = name.replaceAll(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
  return reserved.has(camel) ? `${camel}_` : camel;
}

/** A list of strings on one line. */
export function strings(items: readonly string[]): string {
  return `[${items.map(quote).join(', ')}]`;
}

const pad = (depth: number) => '  '.repeat(depth);

/** An object literal with its entries as given, one per line, closing at `depth`. */
export function block(pairs: readonly (readonly [string, string])[], depth: number): string {
  if (pairs.length === 0) return '{}';
  const lines = pairs.map(([name, value]) => `${pad(depth + 1)}${key(name)}: ${value},`);
  return `{\n${lines.join('\n')}\n${pad(depth)}}`;
}

/** Entries sorted by key, so the same data is always written the same way. */
export function sorted(record: Readonly<Record<string, string>> | undefined): [string, string][] {
  return Object.entries(record ?? {}).toSorted(([a], [b]) => a.localeCompare(b));
}

/**
 * A template literal for text with `{host}`-style placeholders, and the names it takes from the
 * address of an endpoint: `{address}` is its host and port.
 */
export function template(text: string): { readonly code: string; readonly used: string[] } {
  const used: string[] = [];
  const part = (name: string) => {
    if (!used.includes(name)) used.push(name);
    return `\${${name}}`;
  };
  const body = text
    .replaceAll('\\', '\\\\')
    .replaceAll('`', '\\`')
    .replaceAll('${', '\\${')
    .replaceAll(/\{(host|port|address)\}/g, (_, name: string) =>
      name === 'address' ? `${part('host')}:${part('port')}` : part(name),
    );
  return { code: `\`${body}\``, used: used.toSorted() };
}
