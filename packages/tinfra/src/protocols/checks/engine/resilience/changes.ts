/** The example with one value changed. */
export interface Change {
  /** The path of the value that changed, as `items.0.total`. */
  readonly field: string;
  readonly from: unknown;
  readonly to: unknown;
  readonly data: unknown;
}

type Path = readonly string[];
type Random = () => number;

/** More than anyone tries of one field. */
const RANDOM_VALUES = 1000;

function randomFrom(seed: number): Random {
  // Mulberry32: `Math.random` cannot be repeated.
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Every value that can change: numbers, texts, booleans and lists. The rest stays as it is. */
function* fieldsOf(value: unknown, path: Path = []): Generator<{ path: Path; from: unknown }> {
  if (isList(value) || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value)) {
    yield { path, from: value };
  }
  if (!isList(value) && !isPlain(value)) return;
  for (const [key, inner] of Object.entries(value)) yield* fieldsOf(inner, [...path, key]);
}

function replace(value: unknown, [key, ...rest]: Path, to: unknown): unknown {
  if (key === undefined) return to;
  if (isList(value)) {
    return value.map((inner, index) => (String(index) === key ? replace(inner, rest, to) : inner));
  }
  return isPlain(value) ? { ...value, [key]: replace(value[key], rest, to) } : value;
}

function* numbersNear(value: number, random: Random): Generator<number> {
  // Cents stay cents, and units stay units.
  const decimals = String(value).split('.')[1]?.length ?? 0;
  const unit = 10 ** -decimals;
  const round = (number: number) => Number(number.toFixed(decimals));
  yield* [0, round(value + unit), -1, round(value - unit), 1, 2 ** 31];
  const most = Math.max(Math.abs(value) * 10, 100 * unit);
  for (let count = 0; count < RANDOM_VALUES; count += 1) yield round(unit + random() * most);
}

function* textsNear(value: string, random: Random): Generator<string> {
  yield* ['', "O'Brien", 'ñ 漢字 🎉', ` ${value} `];
  yield* [value.toUpperCase(), value.toLowerCase(), 'x'.repeat(1000)];
  const letters = Array.from(value);
  for (let count = 0; letters.length > 0 && count < RANDOM_VALUES; count += 1) {
    const at = Math.floor(random() * letters.length);
    const letter = Math.floor(random() * 36).toString(36);
    yield [...letters.slice(0, at), letter, ...letters.slice(at + 1)].join('');
  }
}

/** First the values that usually break things, then random ones. */
function* valuesNear(value: unknown, random: Random): Generator {
  if (typeof value === 'boolean') yield !value;
  if (typeof value === 'number') yield* numbersNear(value, random);
  if (typeof value === 'string') yield* textsNear(value, random);
  if (isList(value) && value.length > 0) yield* [[], [...value, value[0]]];
}

function* differentValues(value: unknown, random: Random): Generator {
  const seen = new Set([value]);
  for (const other of valuesNear(value, random)) {
    if (!seen.has(other)) yield other;
    seen.add(other);
  }
}

/**
 * Fields take turns, so that all get some. The same seed gives the same changes, and leaving out the
 * fields in `without`, which may grow, does not alter those of the others.
 */
export function* smallChanges(
  example: unknown,
  seed: number,
  without: ReadonlySet<string> = new Set(),
): Generator<Change> {
  let fields = [...fieldsOf(example)].map(({ path, from }, index) => ({
    path,
    from,
    field: path.join('.'),
    values: differentValues(from, randomFrom(seed + index)),
  }));
  while (fields.length > 0) {
    const left: typeof fields = [];
    for (const one of fields) {
      const { path, from, field, values } = one;
      if (without.has(field)) continue;
      const next = values.next();
      if (next.done) continue;
      left.push(one);
      yield { field, from, to: next.value, data: replace(example, path, next.value) };
    }
    fields = left;
  }
}
