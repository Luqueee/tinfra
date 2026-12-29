/**
 * A Tinfra failure with a stable machine-readable code and an optional original cause.
 *
 * @remarks Codes include `resource_failed`, `dependency_cycle`, `timeout`, `unknown_binding`,
 * `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `fragile`, `neither_order` and `operation_crashed`.
 */
export class TinfraError extends Error {
  /**
   * Creates an error with its code, message and standard error options.
   * @param code - Stable snake_case identifier.
   * @param message - Human-readable explanation.
   * @param options - Standard error options, including the original cause.
   */
  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'TinfraError';
  }
}

/**
 * Remembers who called `entry`, and returns what makes a `TinfraError` point there. The trace of an
 * error made inside an Effect only shows Tinfra. Call it before the first `await` of `entry`.
 */
export function blameCaller(entry: (...args: never[]) => unknown): (error: unknown) => unknown {
  const called = { stack: '' };
  Error.captureStackTrace(called, entry);
  return (error) => {
    if (error instanceof TinfraError) {
      const frames = called.stack.split('\n').slice(1);
      error.stack = [`${error.name}: ${error.message}`, ...frames].join('\n');
    }
    return error;
  };
}
