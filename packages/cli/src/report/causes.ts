const MAX_DEPTH = 5;

/** The members of an `AggregateError` and its `cause`, the links below an error. */
function links(error: unknown): unknown[] {
  if (!(error instanceof Error)) return [];
  const members: unknown[] =
    error instanceof AggregateError ? error.errors.slice(0, MAX_DEPTH) : [];
  return error.cause === undefined ? members : [error.cause, ...members];
}

/** A cause that is no error can have a `toString` that throws, or none at all. */
function messageOf(link: unknown): string {
  try {
    return link instanceof Error ? link.message : String(link);
  } catch {
    return 'a value that cannot be shown';
  }
}

/**
 * An error as the CLI prints it without `--verbose`: its message, then one `caused by:` line per
 * link of the cause chain, with no stacks. A message equal to the line before it, an empty one
 * and a link already seen (a circular `cause`) are skipped; the chain stops at a small depth.
 */
export function describeError(error: Error): string {
  const lines = [error.message];
  const seen = new Set<unknown>([error]);
  const walk = (parent: unknown, indent: number, depth: number): void => {
    if (depth >= MAX_DEPTH) return;
    for (const link of links(parent)) {
      if (seen.has(link)) continue;
      seen.add(link);
      const message = messageOf(link);
      const shown =
        message !== '' &&
        message !==
          lines
            .at(-1)
            ?.trim()
            .replace(/^caused by: /, '');
      if (shown) lines.push(`${' '.repeat(indent)}caused by: ${message}`);
      walk(link, link instanceof AggregateError && shown ? indent + 2 : indent, depth + 1);
    }
  };
  walk(error, 2, 0);
  return lines.join('\n');
}
