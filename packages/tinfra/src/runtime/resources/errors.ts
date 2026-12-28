/**
 * A Tinfra failure with a stable machine-readable code and an optional original cause.
 *
 * @remarks Codes include `resource_failed`, `dependency_cycle`, `timeout`, `unknown_binding`,
 * `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `fragile` and `neither_order`.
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
