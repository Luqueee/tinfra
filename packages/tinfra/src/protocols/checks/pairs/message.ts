import { inspect } from 'node:util';
import { closest, ID } from './compare';
import type { Difference, Observed, Serial } from './compare';

const SHOWN = 200;
const LINES = 10;

/** The id is replaced first: cutting could leave a part of it. */
export function clean(text: string, id: string): string {
  const safe = text.replaceAll(id, ID);
  return safe.length > SHOWN ? `${safe.slice(0, SHOWN)}…` : safe;
}

const show = (value: unknown, id: string) =>
  clean(inspect(value, { breakLength: Infinity, depth: 4 }), id);

const first = (lines: readonly string[]) =>
  lines.length > LINES ? [...lines.slice(0, LINES), `  … and ${lines.length - LINES} more`] : lines;

export const orderName = (order: readonly string[]) =>
  order.map((name) => `\`${name}\``).join(' then ');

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

/** How an attempt differs from the order that is closest to it. */
export function differenceLines(
  serial: readonly [Serial, Serial],
  got: Observed,
  { id, names }: { readonly id: string; readonly names: readonly string[] },
): string[] {
  const near = closest(serial, got);
  const accepted = names.flatMap((name) => {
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
