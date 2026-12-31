import { TinfraError } from '../../../errors';
import { isDuration } from '../..';

/**
 * One condition, or a group of them, that says when a resource is usable; HTTP accepts any 2xx
 * unless a status is specified. The conditions of a group are waited for at once, and the group's
 * `timeoutMs` bounds all of them.
 */
export type Ready =
  | { readonly type: 'tcp'; readonly timeoutMs?: number }
  | { readonly type: 'exec'; readonly command: readonly string[]; readonly timeoutMs?: number }
  | {
      readonly type: 'http';
      readonly path: string;
      readonly status?: number;
      readonly timeoutMs?: number;
    }
  /** Matches a line that this start wrote so far, also before the wait began. */
  | { readonly type: 'log'; readonly matches: RegExp; readonly timeoutMs?: number }
  /** The health check of the image reports healthy; refused when the image has none. */
  | { readonly type: 'imageHealth'; readonly timeoutMs?: number }
  | {
      readonly type: 'probe';
      /** Retried while it resolves `false`; `signal` aborts at the deadline or on cancellation. */
      probe(
        outputs: Readonly<Record<string, string>>,
        options: { readonly signal: AbortSignal },
      ): Promise<boolean>;
      readonly timeoutMs?: number;
    }
  /** Every condition; what can stop being true is still true when the last one is met. */
  | {
      readonly all: readonly [Ready, ...Ready[]];
      readonly timeoutMs?: number;
      readonly any?: never;
    }
  /** The first condition that is met. */
  | {
      readonly any: readonly [Ready, ...Ready[]];
      readonly timeoutMs?: number;
      readonly all?: never;
    };

export type ReadyLeaf = Extract<Ready, { readonly type: string }>;

export type ReadyGroup<Leaf> =
  | {
      readonly all: readonly [ReadyTree<Leaf>, ...ReadyTree<Leaf>[]];
      readonly timeoutMs?: number;
      readonly any?: never;
    }
  | {
      readonly any: readonly [ReadyTree<Leaf>, ...ReadyTree<Leaf>[]];
      readonly timeoutMs?: number;
      readonly all?: never;
    };

/** `Ready` over the conditions one kind of resource can observe. */
export type ReadyTree<Leaf> = Leaf | ReadyGroup<Leaf>;

export interface LeafShape {
  readonly type: string;
  readonly timeoutMs?: number;
}

export function isGroup<Leaf extends LeafShape>(node: ReadyTree<Leaf>): node is ReadyGroup<Leaf> {
  return 'all' in node || 'any' in node;
}

/** Refuses a declaration, before any engine is asked for anything. */
export function invalid(why: string): never {
  throw new TinfraError('invalid_options', why);
}

function checkNonEmpty(children: unknown): void {
  if (!Array.isArray(children) || children.length === 0)
    invalid('ready.all and ready.any need at least one condition');
}

export function childrenOf<Leaf>(group: ReadyGroup<Leaf>): readonly ReadyTree<Leaf>[] {
  if ('type' in group || ('all' in group && 'any' in group))
    invalid('ready takes one of "type", "all" and "any"');
  const children = group.all ?? group.any ?? [];
  checkNonEmpty(children);
  return children;
}

/**
 * Walks the whole declaration, so that `any` cannot hide a branch that could never work. `leaf`
 * refuses what this kind of resource cannot observe.
 *
 * @throws If a node is neither one condition nor one nonempty group, or has an invalid duration.
 */
export function checkTree<Leaf extends LeafShape>(
  ready: ReadyTree<Leaf>,
  leaf: (leaf: Leaf) => void,
): void {
  if (typeof ready !== 'object' || ready === null) invalid('ready needs a condition');
  const { timeoutMs } = ready;
  if (timeoutMs !== undefined && !isDuration(timeoutMs))
    invalid('ready.timeoutMs must be a whole number of milliseconds from 1');
  if (!isGroup(ready)) return leaf(ready);
  for (const child of childrenOf(ready)) checkTree(child, leaf);
}

/**
 * `path` on `base`; refuses one that would leave it, such as `//other` or a full URL, and what a
 * URL parser rewrites, backslashes and control characters. The refusal does not quote the path.
 */
export function localUrl(path: string, base = 'http://localhost'): URL {
  const local = typeof path === 'string' && /^\/(?!\/)/.test(path) && !/[\\\p{Cc}]/u.test(path);
  // `new URL` quotes what it cannot parse, so ask first.
  const url = local && URL.canParse(path, base) ? new URL(path, base) : undefined;
  if (url?.origin !== new URL(base).origin) invalid('Readiness path must be a local absolute path');
  return url;
}

const isArgument = (part: unknown): part is string =>
  typeof part === 'string' && !part.includes('\0');

function checkCommand(command: unknown): void {
  if (!Array.isArray(command) || !command.every(isArgument) || !command[0]?.trim())
    invalid('ready.command needs a program and its arguments, as text without NUL');
}

function checkHttp(path: string, status: unknown): void {
  localUrl(path);
  if (status === undefined) return;
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599)
    invalid('ready.status must be an HTTP status from 100 to 599');
}

/** Rejects a condition that could not run; endpoints are the resource's to check. */
export function checkLeaf(leaf: ReadyLeaf): void {
  switch (leaf.type) {
    case 'exec':
      return checkCommand(leaf.command);
    case 'http':
      return checkHttp(leaf.path, leaf.status);
    case 'log':
      if (!(leaf.matches instanceof RegExp)) invalid('ready.matches needs a regular expression');
      return;
    case 'probe':
      if (typeof leaf.probe !== 'function') invalid('ready.probe needs a function');
      return;
    case 'tcp':
    case 'imageHealth':
      return;
    default:
      invalid('ready.type is "tcp", "exec", "http", "log", "imageHealth" or "probe"');
  }
}

/** What a TCP or HTTP probe connects to. */
type Probed = Readonly<Record<string, { readonly protocol: string; readonly port: number }>>;

/**
 * The endpoint a TCP or HTTP probe connects to: the one `ready.endpoint` names, or the only port
 * that can answer. Never the first one declared.
 *
 * @throws If there is none, or there are several and none is named.
 */
export function probeEndpoint(
  { type, endpoint }: { readonly type: 'tcp' | 'http'; readonly endpoint?: string },
  endpoints: Probed = {},
): Probed[string] {
  const answers = ({ protocol }: Probed[string]) =>
    type === 'tcp' || protocol === 'http' || protocol === 'https';
  if (endpoint !== undefined) {
    const named = Object.hasOwn(endpoints, endpoint) ? endpoints[endpoint] : undefined;
    if (!named) invalid(`ready.endpoint "${endpoint}" is not a declared endpoint`);
    if (!answers(named)) invalid(`ready.endpoint "${endpoint}" does not speak HTTP`);
    return named;
  }
  const [only, ...others] = Object.values(endpoints).filter(answers);
  const what = type === 'http' ? 'HTTP' : 'TCP';
  if (!only)
    invalid(`The ${what} readiness probe needs an endpoint: declare one, or use an exec probe`);
  const differs = (other: Probed[string]) =>
    other.port !== only.port || (type === 'http' && other.protocol !== only.protocol);
  if (others.some(differs))
    invalid(`The ${what} readiness probe has several endpoints: name one in ready.endpoint`);
  return only;
}
