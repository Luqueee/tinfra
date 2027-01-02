import type { ExchangeRequest } from '../driver';
import type { ObserveOptions, WebOperation } from './types';

/** What makes a request the one a slot waits for. */
export interface Selector {
  /** Where the request must go, as `URL.origin` spells it. */
  readonly origin: string;
  readonly method: string;
  readonly segments: readonly Segment[];
  /** Lower-case names. */
  readonly headers: Readonly<Record<string, string>>;
}

/** A path segment: its text, or the pattern its parameters make of it. */
type Segment = string | RegExp;

const parameter = /:[A-Za-z0-9_]+|\{[^{}]+\}/;

function segment(text: string): Segment {
  if (!parameter.test(text)) return encodeURI(text);
  const literals = text.split(new RegExp(parameter, 'g'));
  const escaped = literals.map((part) => encodeURI(part).replace(/[.*+?^$()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('[^/]+')}$`);
}

// The value may carry credentials or a token, so the error does not repeat it.
function originOf(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const web = url?.protocol === 'http:' || url?.protocol === 'https:';
  if (url && web && url.href === `${url.origin}/`) return url.origin;
  throw new TypeError(
    "observe: match.origin must be an http(s) origin such as 'http://localhost:8000', without path, query or credentials",
  );
}

/** What `operation` takes: its method and path on `page` unless `match` says otherwise. */
export function selector(
  operation: WebOperation,
  page: string,
  { origin, headers = {} }: NonNullable<ObserveOptions['match']> = {},
): Selector {
  return {
    origin: origin === undefined ? page : originOf(origin),
    method: operation.method.toUpperCase(),
    segments: operation.path.split('/').map(segment),
    headers: Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
    ),
  };
}

function fits(expected: Segment, actual: string): boolean {
  return typeof expected === 'string' ? expected === actual : expected.test(actual);
}

/** Whether the method and the path of a request are the ones `wanted` describes, anywhere. */
export function routes(wanted: Selector, request: ExchangeRequest): boolean {
  if (request.method.toUpperCase() !== wanted.method) return false;
  const path = new URL(request.url).pathname.split('/');
  if (path.length !== wanted.segments.length) return false;
  return wanted.segments.every((expected, at) => fits(expected, path[at] ?? ''));
}

/** Whether a request is the one `wanted` describes. */
export function selects(wanted: Selector, request: ExchangeRequest): boolean {
  if (!routes(wanted, request) || new URL(request.url).origin !== wanted.origin) return false;
  const headers = Object.entries(request.headers);
  return Object.entries(wanted.headers).every(([name, value]) =>
    headers.some(([key, actual]) => key.toLowerCase() === name && actual === value),
  );
}

// Two patterns count as overlapping: which paths each takes cannot be compared.
function shares(a: Segment, b: Segment): boolean {
  if (typeof a === 'string') return fits(b, a);
  return typeof b === 'string' ? a.test(b) : true;
}

function overlaps(a: Selector, b: Selector): boolean {
  if (a.origin !== b.origin || a.method !== b.method) return false;
  if (a.segments.length !== b.segments.length) return false;
  if (!a.segments.every((part, at) => shares(part, b.segments[at] ?? ''))) return false;
  return Object.entries(a.headers).every(
    ([name, value]) => b.headers[name] === undefined || b.headers[name] === value,
  );
}

const claimed = new WeakMap<object, Set<Selector>>();

/**
 * Takes the selectors of one observation on a page until the returned release.
 *
 * @throws TypeError If one request could satisfy two of them, or one of another observation.
 */
export function claim(page: object, wanted: readonly Selector[]): () => void {
  const held = claimed.get(page) ?? new Set<Selector>();
  claimed.set(page, held);
  const others = [...held];
  for (const next of wanted) {
    if (others.some((other) => overlaps(other, next)))
      throw new TypeError(
        'observe: two selectors could claim the same request; tell them apart with match.origin or match.headers',
      );
    others.push(next);
  }
  for (const next of wanted) held.add(next);
  return () => {
    for (const next of wanted) held.delete(next);
  };
}
