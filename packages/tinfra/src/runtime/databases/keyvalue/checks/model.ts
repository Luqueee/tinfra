/** What the store under test needs. */
export interface KeyValueConformanceOptions {
  /** The outputs of the running store, such as `url`. */
  readonly outputs: Readonly<Record<string, string>>;
  /** Every key the suite touches starts with it, and the suite removes them; use one nobody else uses. */
  readonly prefix: string;
  /** Set to `false` for a technology without publish/subscribe: the suite checks it offers none. Default `true`. */
  readonly pubsub?: boolean;
  /** Set to `false` for a technology without numbered databases: the suite checks it offers none. Default `true`. */
  readonly databases?: boolean;
}

/** One check of the conformance suite. */
export interface KeyValueConformanceCheck {
  readonly name: string;
  /** Rejects when the driver breaks the contract. */
  run(): Promise<void>;
}
