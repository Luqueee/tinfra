import type { Problem, Ready } from '../../manifest';
import { isRecord, positive, problem } from '../fields';

/** One condition of a readiness declaration. */
export type Condition = Extract<Ready, { readonly type: string }>;

const types: readonly Condition['type'][] = ['http', 'tcp', 'exec', 'imageHealth', 'started'];

/** The longest delay a timer can hold. */
const longest = 2_147_483_647;

const usage =
  'Use { type: "http", path: "/health" }, "tcp", "exec" with a command, "imageHealth", "started" for a worker, or { "all": [...] } or { "any": [...] } of them';

function bad(owner: string, what: string): Problem[] {
  return [problem('bad-ready', `${owner}: ${what}`, usage)];
}

function isCondition(ready: Readonly<Record<string, unknown>>): ready is Condition {
  return types.some((type) => type === ready['type']);
}

function timeProblems(owner: string, time: unknown): Problem[] {
  return time === undefined || (typeof time === 'number' && time <= longest && positive(time))
    ? []
    : bad(owner, `a readiness time is a whole number of milliseconds from 1 to ${longest}`);
}

/** A path that stays on the checked host, by the rule the runtime applies to it. */
function isLocalPath(path: unknown): boolean {
  // The URL parser drops tabs and line breaks and reads `\` as `/`: `/\t/host` names a host.
  if (typeof path !== 'string' || /\p{Cc}/u.test(path) || !/^\/(?![/\\])/.test(path)) return false;
  const base = 'http://localhost';
  return new URL(path, base).origin === base;
}

function isStatus(status: unknown): boolean {
  if (status === undefined) return true;
  return typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599;
}

// Data may hold anything, secrets included: no message repeats what it was given.
function httpProblems(
  owner: string,
  { path, status }: Extract<Condition, { readonly type: 'http' }>,
): Problem[] {
  if (!isLocalPath(path))
    return bad(owner, 'the readiness path must start with one "/" and stay on the checked host');
  return isStatus(status) ? [] : bad(owner, 'ready.status must be an HTTP status, 100 to 599');
}

function execProblems(owner: string, command: unknown): Problem[] {
  const parts: readonly unknown[] = Array.isArray(command) ? command : [];
  const [program] = parts;
  return typeof program === 'string' &&
    program.trim() !== '' &&
    parts.every((part) => typeof part === 'string' && !part.includes('\0'))
    ? []
    : bad(owner, 'the readiness command must be a program and its arguments, as text');
}

function conditionProblems(owner: string, condition: Condition): Problem[] {
  if (condition.type === 'started') return timeProblems(owner, condition.settleMs);
  const time = timeProblems(owner, condition.timeoutMs);
  if (condition.type === 'http') return [...httpProblems(owner, condition), ...time];
  if (condition.type === 'exec') return [...execProblems(owner, condition.command), ...time];
  return time;
}

function groupProblems(
  owner: string,
  group: Readonly<Record<string, unknown>>,
  refused: (condition: Condition) => Problem[],
): Problem[] {
  const { all, any, type, timeoutMs } = group;
  if (type !== undefined || (all !== undefined && any !== undefined))
    return bad(owner, 'ready takes one of "type", "all" and "any"');
  const members: unknown = all ?? any;
  if (!Array.isArray(members) || members.length === 0)
    return bad(owner, '"all" and "any" need at least one readiness check');
  return [
    ...timeProblems(owner, timeoutMs),
    ...members.flatMap((member: unknown) => readyProblems(owner, member, refused)),
  ];
}

/**
 * Every problem of a readiness declaration, of each branch of a group too, so that `any` cannot
 * hide one that could never work. `refused` says what this kind of binding cannot check.
 */
export function readyProblems(
  owner: string,
  ready: unknown,
  refused: (condition: Condition) => Problem[],
): Problem[] {
  if (!isRecord(ready)) return bad(owner, 'ready is not a readiness check');
  if (ready['all'] !== undefined || ready['any'] !== undefined)
    return groupProblems(owner, ready, refused);
  if (!isCondition(ready)) return bad(owner, 'a manifest cannot declare this readiness check');
  return [...conditionProblems(owner, ready), ...refused(ready)];
}

/** The conditions of a declaration, also inside groups; `readyProblems` reports what is not one. */
export function conditionsOf(ready: unknown): readonly Condition[] {
  if (!isRecord(ready)) return [];
  const members: unknown = ready['all'] ?? ready['any'];
  if (Array.isArray(members)) return members.flatMap((member: unknown) => conditionsOf(member));
  return isCondition(ready) ? [ready] : [];
}
