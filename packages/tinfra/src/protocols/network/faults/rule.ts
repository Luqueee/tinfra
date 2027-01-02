import type { CheckContext } from '../../checks';
import type { FaultRequest, HttpFaultSeen } from './model';

/** A `when` of any body type. A method, so that a typed one fits. */
export interface AnyWhen {
  test(request: FaultRequest, context: CheckContext): boolean;
}

/** What an activation does. `observe` only lists the calls that could be broken. */
export interface Rule {
  readonly kind: HttpFaultSeen['fault'] | 'observe';
  readonly service?: string | undefined;
  readonly method?: string | undefined;
  /** A template; with `turn`, the generalized path of one discovered call. */
  readonly path?: string | undefined;
  readonly turn?: number;
  /** For `respond`, what is answered; for `loseReply`, the only status whose reply is lost. */
  readonly status?: number | undefined;
  readonly delayMs?: number | undefined;
  readonly once: boolean;
  readonly when?: AnyWhen['test'] | undefined;
  /** Refuses a call on a borrowed target that no grant covers. */
  readonly permits?: (call: Incoming) => boolean;
}

const NAMES: Record<HttpFaultSeen['fault'], string> = {
  loseReply: 'reply lost',
  unreachable: 'unreachable',
  respond: 'error',
  latency: 'delayed',
};

export const pathOf = (url: string) => url.replace(/\?.*$/s, '');

/** `/orders/42?x=1` is `/orders/:id`, so that every attempt makes the same calls. */
export const generalize = (path: string, id: string) =>
  path
    .replace(/\?.*$/s, '')
    .split('/')
    .map((part) =>
      part.includes(id) || /^\d+$|\d.*[a-z].*\d|[0-9a-f-]{20,}/i.test(part) ? ':id' : part,
    )
    .join('/');

/** `pay` is sent as `/pay`, so both are one path. */
export const rooted = (path: string) => (path.startsWith('/') ? path : `/${path}`);

/** As `interpolatePath` of the HTTP client reads a path: `:id` and `{id}`, also inside a segment. */
const placeholder = /:[A-Za-z0-9_]+|\{[^{}]+\}/;

export const hasParameter = (segment: string) => placeholder.test(segment);

/**
 * Each parameter takes one character or more. The text between two of them is taken where it first
 * occurs, which leaves the most for what follows: no regex, which would try every other place too.
 */
function matches(wanted: string, got: string): boolean {
  if (!hasParameter(wanted)) return wanted === got;
  const [head = '', ...between] = wanted.split(placeholder);
  const tail = between.pop() ?? '';
  if (!got.startsWith(head)) return false;
  let end = head.length;
  for (const text of between) {
    const found = got.indexOf(text, end + 1);
    if (found === -1) return false;
    end = found + text.length;
  }
  return got.length - tail.length > end && got.endsWith(tail);
}

export function fits(template: string, path: string): boolean {
  const wanted = template.split('/');
  const got = path.split('/');
  return wanted.length === got.length && wanted.every((part, at) => matches(part, got[at] ?? ''));
}

/** A declared path as it is matched: rooted, and without the query that is fixed in it. */
export const declaredPath = (path: string) => pathOf(rooted(path));

export interface Incoming {
  readonly service: string;
  readonly method: string;
  readonly url: string;
}

/** What can be told from the line of a request, before reading anything else. */
export function selects(rule: Rule, { service, method, url }: Incoming, id: string): boolean {
  if (rule.service !== undefined && rule.service !== service) return false;
  if (rule.method !== undefined && rule.method !== method) return false;
  if (rule.path === undefined) return true;
  const path = pathOf(url);
  return rule.turn === undefined ? fits(rule.path, path) : generalize(path, id) === rule.path;
}

/** Names and route templates only. */
export function labelOf(
  fault: HttpFaultSeen['fault'],
  rule: Rule,
  call: Incoming,
  id: string,
): string {
  const name = NAMES[fault];
  const what = fault === 'respond' ? `${name} ${rule.status}` : name;
  const path = rule.path ?? generalize(pathOf(call.url), id);
  return `${what}: ${call.service} ${call.method} ${path}`;
}

/** Only a lost reply may ask for the status that the service answered with. */
export const answers = ({ kind, status }: Rule, upstreamStatus: number | undefined) =>
  kind !== 'loseReply' || status === undefined || status === upstreamStatus;

/** Why this call of a borrowed target may not be broken, if so. */
export function withheld(rule: Rule, call: Incoming, id: string): string | undefined {
  if (!rule.permits || rule.permits(call)) return undefined;
  const path = generalize(pathOf(call.url), id);
  return `not broken, as \`allow.faults\` of the borrowed target does not cover it: ${call.service} ${call.method} ${path}`;
}

/** What was asked for, for the message when no call qualified. */
export function described({ service, method, path, status, kind }: Rule): string {
  const answered = kind === 'loseReply' && status !== undefined ? ` answering ${status}` : '';
  return [service, method, path].filter(Boolean).join(' ') + answered;
}

export type View = () => FaultRequest;

/**
 * Runs `when`. Anything but a boolean answer selects nothing; a text says why it could not be
 * answered: it threw, or read a body that it cannot have.
 */
export function asked(when: AnyWhen['test'], view: View, context: CheckContext): boolean | string {
  let unreadable = false;
  const request = view();
  const guarded: FaultRequest = {
    method: request.method,
    path: request.path,
    query: request.query,
    headers: request.headers,
    get body() {
      try {
        return request.body;
      } catch (error) {
        unreadable = true;
        throw error;
      }
    },
  };
  let answer: unknown;
  try {
    answer = when(guarded, context);
  } catch {
    return '`when` threw, so nothing was broken on that call';
  }
  return unreadable
    ? '`when` read a body that is compressed or larger than 1 MiB'
    : answer === true;
}
