/*
 * Reads which bindings a test callback asks for from the text of its first parameter. It only
 * knows `()` and an object pattern with plain keys; everything else is opaque, never guessed.
 */

/** Space and comments, then: a string, a word, `...` or one character. A `/` matches nothing. */
const lexeme =
  /\s+|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|\$(?!\{)|[^`\\$])*`|[\p{ID_Continue}$]+|\.\.\.|[^/\s"'`])/uy;

const word = /^[\p{ID_Continue}$]+$/u;
const opening = new Set(['(', '[', '{']);
const closing = new Set([')', ']', '}']);

/** The next token, or `undefined` at the end or at what is not understood. */
type Next = () => string | undefined;

function tokens(source: string): Next {
  let at = 0;
  const exec = () => {
    lexeme.lastIndex = at;
    const match = lexeme.exec(source);
    if (match) at = lexeme.lastIndex;
    return match;
  };
  return () => {
    let match = exec();
    // Space and comments match without a token.
    while (match && match[1] === undefined) match = exec();
    return match?.[1];
  };
}

/** Passes over an expression or a pattern, up to the `,` or the bracket that ends it. */
function skip(next: Next): string | undefined {
  let depth = 0;
  for (let token = next(); token !== undefined; token = next()) {
    if (depth === 0 && (token === ',' || closing.has(token))) return token;
    if (opening.has(token)) depth += 1;
    else if (closing.has(token)) depth -= 1;
  }
  return undefined;
}

/** Whether what comes before the parameters is a function or a method; consumes their `(`. */
function opensParameters(next: Next): boolean {
  let token = next();
  if (token === 'class') return false;
  while (token !== '(') {
    if (token === undefined || !(word.test(token) || /^["'*#]/.test(token))) return false;
    token = next();
  }
  return true;
}

function keyOf(token: string | undefined): string | undefined {
  if (token === undefined) return undefined;
  if (word.test(token)) return token;
  return /^["']/.test(token) && !token.includes('\\') ? token.slice(1, -1) : undefined;
}

/** The property names of an object pattern whose `{` was consumed. */
function keys(next: Next): readonly string[] | undefined {
  const names: string[] = [];
  let token = next();
  while (token !== '}') {
    const name = keyOf(token);
    if (name === undefined) return undefined;
    names.push(name);
    token = next();
    // A local name, a nested pattern or a default: none of them changes what is asked for.
    if (token === ':' || token === '=') token = skip(next);
    if (token === ',') token = next();
    else if (token !== '}') return undefined;
  }
  return names;
}

function read(source: string): readonly string[] | undefined {
  // A bound or built-in function shows `()` whatever it takes.
  if (/\{\s*\[native code\]\s*\}$/.test(source)) return undefined;
  const next = tokens(source);
  if (!opensParameters(next)) return undefined;
  const first = next();
  if (first === ')') return [];
  if (first !== '{') return undefined;
  const names = keys(next);
  if (!names) return undefined;
  let after = next();
  if (after === '=') after = skip(next);
  return after === ',' || after === ')' ? names : undefined;
}

const known = new WeakMap<object, readonly string[] | null>();

/** The bindings the first parameter of `fn` destructures, or `undefined` when it does not say. */
export function signatureNeeds(fn: (...args: never[]) => unknown): readonly string[] | undefined {
  let needs = known.get(fn);
  if (needs === undefined) {
    needs = read(Function.prototype.toString.call(fn)) ?? null;
    known.set(fn, needs);
  }
  return needs ?? undefined;
}
