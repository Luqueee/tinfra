import { stripVTControlCharacters } from 'node:util';
import { clean, differenceLines, orderName } from '../checks';
import type { Serial } from '../checks';
import type { Broken, Reply } from './model';

const ALLOW = 'If you expect this, set `allowCrashes: true`.';

/** The start of an error message, without colours. */
export function brief(error: unknown, id: string): string {
  const text = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  const line = text.split('\n').find((one) => one.trim() !== '');
  return clean(line ?? 'failed without a message', id);
}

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
  else {
    const who = { id: broken.id, names: replies.map(({ name }) => name) };
    lines.push(...differenceLines(serial, got, who));
  }
  return lines.join('\n');
}
