import { inspect, stripVTControlCharacters } from 'node:util';
import { closest, ID } from './compare';
import type { Difference } from './compare';
import type { Broken, Outcome, Reply, Serial } from './model';

const SHOWN = 200;
const LINES = 10;
const ALLOW = 'If you expect this, set `allowCrashes: true`.';

/** The id is replaced first: cutting could leave a part of it. */
function clean(text: string, id: string): string {
  const safe = text.replaceAll(id, ID);
  return safe.length > SHOWN ? `${safe.slice(0, SHOWN)}…` : safe;
}

/** The start of an error message, without colours. */
export function brief(error: unknown, id: string): string {
  const text = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  const line = text.split('\n').find((one) => one.trim() !== '');
  return clean(line ?? 'failed without a message', id);
}

const show = (value: unknown, id: string) =>
  clean(inspect(value, { breakLength: Infinity, depth: 4 }), id);

const first = (lines: readonly string[]) =>
  lines.length > LINES ? [...lines.slice(0, LINES), `  … and ${lines.length - LINES} more`] : lines;

export const orderName = (order: readonly string[]) =>
  order.map((name) => `\`${name}\``).join(' then ');

export const crashedAloneMessage = (order: readonly string[], { name, said }: Reply) =>
  `\`${name}\` crashed in ${orderName(order)}, without sending both at once. It ${said}.\n${ALLOW}`;

/** `crashes` has, for each attempt, the replies that crashed in it. */
export function crashedMessage(
  names: readonly string[],
  crashes: readonly (readonly Reply[])[],
): string {
  const lines = names.flatMap((name) => {
    const found = crashes.flatMap((replies) => replies.find((reply) => reply.name === name) ?? []);
    const [one] = found;
    return one ? [`  ${name}: ${one.said}, in ${found.length} of ${crashes.length} attempts`] : [];
  });
  return [
    'Sent at once, the application crashed, although each result is what one of the orders leaves:',
    ...lines,
    ALLOW,
  ].join('\n');
}

/** Where two runs of the same order differ in what `read` returned. Each run has its own id. */
export function unstableMessage(
  order: readonly string[],
  found: readonly Difference[],
  [one, other]: readonly [string, string],
): string {
  const lines = found.map(
    ({ path, expected, got }) =>
      `  ${path.replaceAll(one, ID).replaceAll(other, ID) || 'value'}: ${show(expected, one)} in one, ${show(got, other)} in the other`,
  );
  return [
    `Two runs of ${orderName(order)} differ in what \`read\` returns:`,
    ...first(lines),
    'Leave out of `read` what is new each time, like a date or an identifier. If a value should be the same, check what `given` creates.',
  ].join('\n');
}

function difference(
  serial: readonly [Serial, Serial],
  got: Outcome,
  { id, replies }: Broken,
): string[] {
  const near = closest(serial, got);
  const accepted = replies.flatMap(({ name }) => {
    const then = near.accepted.includes(name);
    if (then === got.accepted.includes(name)) return [];
    return [`  \`${name}\` is ${then ? 'accepted' : 'refused'} in that order`];
  });
  const read = near.differences.map(
    ({ path, expected, got: seen }) =>
      `  ${path.replaceAll(id, ID) || 'value'}: expected ${show(expected, id)}, got ${show(seen, id)}`,
  );
  const lines = [...accepted, ...first(read)];
  if (read.length === 0) lines.push(`  \`read\` returned ${show(got.read, id)}`);
  const title =
    read.length > 0
      ? `\`read\` compared with ${orderName(near.order)}, which is closest:`
      : `\`read\` is the same as after ${orderName(near.order)}; only what was accepted differs:`;
  return [title, ...lines];
}

/** What a broken attempt got, and how that differs from both orders. */
export function brokenMessage(serial: readonly [Serial, Serial], broken: Broken): string {
  const { attempt, tries, replies, again, got } = broken;
  const names = replies.map(({ name }) => `\`${name}\``).join(' and ');
  const lines = [
    `Sent at once, ${names} leave a result that neither order leaves (attempt ${attempt} of ${tries}).`,
    ...replies.map(({ name, said }) => `  ${name}: ${said}`),
    ...again.map(({ name, said }) => `  ${name}, sent again: ${said}`),
  ];
  if ('threw' in got) lines.push(`\`read\` threw: ${got.threw}`);
  else lines.push(...difference(serial, got, broken));
  return lines.join('\n');
}
