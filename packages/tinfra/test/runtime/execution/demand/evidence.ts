/** A failure and everything it carries: causes, combined errors and failed releases. */
export function carried(error: unknown): unknown[] {
  if (!(error instanceof Error)) return [error];
  const combined: unknown[] = error instanceof AggregateError ? error.errors : [];
  const cleanup: unknown = Reflect.get(error, 'cleanup');
  const releases: unknown[] = Array.isArray(cleanup) ? cleanup : [];
  const rest = [...combined, ...releases];
  if (error.cause !== undefined) rest.push(error.cause);
  return [error, ...rest.flatMap(carried)];
}
