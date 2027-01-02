import { mask } from './mask';
import { framesOf, isError, madeByTinfra } from './origin';
import { positionOf, recordedCode } from './position';
import { chain, field } from './read';

const MAX_DEPTH = 5;

const isAggregate = (error: unknown) => chain(error).includes(AggregateError.prototype);

/** The members of an `AggregateError` and its `cause`, the links below an error. */
function links(error: unknown): unknown[] {
  if (!isError(error)) return [];
  const errors = isAggregate(error) ? field(error, 'errors') : undefined;
  const members = chain(errors).includes(Array.prototype)
    ? Array.from({ length: MAX_DEPTH }, (_, index) => field(errors, index)).filter(
        (member) => member !== undefined,
      )
    : [];
  const cause = field(error, 'cause');
  return cause === undefined ? members : [cause, ...members];
}

function identifier(value: unknown): string | undefined {
  return typeof value === 'string' && /^[\w.-]{1,64}$/.test(value) ? value : undefined;
}

/** What one link says: the message of Tinfra's errors, only name, code and place of any other. */
function lineOf(link: unknown): {
  readonly text: string;
  readonly ours: boolean;
} {
  if (!isError(link)) {
    const type = link === null ? 'null' : typeof link;
    return { text: `a value of type ${type}`, ours: false };
  }
  if (madeByTinfra(link)) {
    const message = field(link, 'message');
    return {
      text: typeof message === 'string' ? mask(message) : '',
      ours: true,
    };
  }
  const name = identifier(field(link, 'name')) ?? 'Error';
  const code = identifier(field(link, 'code') ?? recordedCode(link));
  const at = positionOf(link);
  const text = code === undefined ? name : `${name} (${code})`;
  return { text: at === undefined ? text : `${text} at ${at}`, ours: false };
}

const framed = (link: unknown, indent: number) =>
  isError(link) ? framesOf(link).map((frame) => mask(`${' '.repeat(indent)}${frame.trim()}`)) : [];

/**
 * A failure as the CLI prints it: its message, then one `caused by:` line per link of the cause
 * chain, and with `verbose` the stack frames of Tinfra's errors. A message equal to the line before
 * it, an empty one and a link already seen (a circular `cause`) are skipped; the chain stops at a
 * small depth. Of an error that Tinfra did not create, only its name, code and position are said.
 */
export function describeError(error: unknown, verbose = false): string {
  const top = lineOf(error);
  const lines = [top.text, ...(verbose && top.ours ? framed(error, 4) : [])];
  let last = top.text;
  const seen = new Set<unknown>([error]);
  const walk = (parent: unknown, indent: number, depth: number): void => {
    if (depth >= MAX_DEPTH) return;
    for (const link of links(parent)) {
      if (seen.has(link)) continue;
      seen.add(link);
      const { text, ours } = lineOf(link);
      const shown = text !== '' && text !== last;
      if (shown) {
        last = text;
        lines.push(`${' '.repeat(indent)}caused by: ${text}`);
        if (verbose && ours) lines.push(...framed(link, indent + 4));
      }
      walk(link, shown && isAggregate(link) ? indent + 2 : indent, depth + 1);
    }
  };
  walk(error, 2, 0);
  return lines.join('\n');
}
