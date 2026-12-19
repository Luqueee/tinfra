/** Both failures of an operation and its cleanup, the primary one first. */
export function combineFailures(
  primary: unknown,
  cleanup: unknown,
  message: string,
): AggregateError {
  return new AggregateError([primary, cleanup], message);
}

/** Runs the cleanup of a failed start and returns the failure to throw: the original, or both. */
export async function discard(
  error: unknown,
  cleanup: () => Promise<unknown>,
  message: string,
): Promise<unknown> {
  try {
    await cleanup();
    return error;
  } catch (failure) {
    return combineFailures(error, failure, message);
  }
}
