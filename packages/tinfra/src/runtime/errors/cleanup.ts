/** Failures put together here. The private field tells them apart without inspecting a foreign value. */
class CombinedFailure extends AggregateError {
  readonly #listed: readonly unknown[];

  constructor(listed: readonly unknown[], message: string) {
    super(listed, message, { cause: listed[0] });
    this.#listed = listed;
  }

  static listedIn(failure: unknown): readonly unknown[] | undefined {
    return typeof failure === 'object' && failure !== null && #listed in failure
      ? failure.#listed
      : undefined;
  }
}

/**
 * One failure stays as it is; several become one list, whose first is also the `cause`, with those
 * already combined here listed one by one. Equal values stay: two operations can fail with the same.
 */
export function combineFailures(
  failures: readonly unknown[],
  message = 'Execution and cleanup failed',
): unknown {
  if (failures.length === 1) return failures[0];
  const listed = failures.flatMap((failure) => CombinedFailure.listedIn(failure) ?? [failure]);
  return new CombinedFailure(listed, message);
}

/** The failures `combineFailures` listed in `error`, or `error` alone. */
export function listedFailures(error: unknown): readonly unknown[] {
  return CombinedFailure.listedIn(error) ?? [error];
}

/**
 * What `error` adds to `primary`, for a caller that knows `error` passed `primary` on: nothing when
 * it is `primary` itself, the rest when `primary` leads it.
 */
export function failuresAfter(error: unknown, primary: unknown): readonly unknown[] {
  if (Object.is(error, primary)) return [];
  const listed = CombinedFailure.listedIn(error);
  return listed && Object.is(listed[0], primary) ? listed.slice(1) : [error];
}
