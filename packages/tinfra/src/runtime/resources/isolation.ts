/** How long a private copy of a resource lives: for one test, or for every test of one file. */
export type IsolationScope = 'suite' | 'test';

/** What a resource that can isolate itself receives when it prepares for a session. */
export interface IsolationContext {
  /** Unique id of this session; prefix whatever is created with it, so leftovers can be found. */
  readonly session: string;
  readonly signal: AbortSignal;
}

/** A private copy of a resource's outputs, owned by one scope. */
export interface Fork {
  /** The outputs the scope sees for this resource; they replace the shared ones. */
  readonly outputs: Readonly<Record<string, string>>;
  /** Removes the copy; called when the scope closes, even if a test failed. */
  release(options: { readonly signal: AbortSignal }): Promise<void>;
  /**
   * On a copy: describes how to reach it (a connection URL, say), without any I/O. Called instead
   * of `release` when its scope failed and the binding asked for `keep`.
   */
  keep?(): string;
  /**
   * On what `prepare` returned: describes every copy that still exists, such as the ones kept
   * after a failure, so the host can list them before it releases the session.
   */
  kept?(): Promise<readonly string[]>;
}

/**
 * How a resource that holds data gives each test or file its own private copy, so the user writes
 * and maintains nothing. The resource is shared by the whole session; this port makes the copies.
 *
 * @remarks `prepare` runs once, in the process that acquires the resource; `fork` runs in the
 * process that runs the tests, from the outputs `prepare` returned, so those must be plain strings.
 */
export interface Isolation {
  /** Whether copies offer `keep`; required by `bind(..., { keep })`. */
  readonly keeps?: true;
  /**
   * Gets the resource ready to be copied, once per session, and returns the outputs every fork
   * starts from (the shared outputs plus whatever the copies need).
   *
   * @param outputs - The outputs of the acquired resource.
   * @param context - The session id and a cancellation signal.
   * @returns The outputs for forks, and `release`, which removes the preparation and any copy left.
   */
  prepare(outputs: Readonly<Record<string, string>>, context: IsolationContext): Promise<Fork>;
  /**
   * The URL of the private template that `prepare` just made, where a declared migration runs before
   * anything copies it. Without it, an isolated binding cannot declare `migrate`.
   *
   * @param prepared - What `prepare` returned as `outputs`.
   * @returns The URL of a new database of this session and binding: never that of the shared server,
   * of a copy or of another binding.
   */
  templateUrl?(prepared: Readonly<Record<string, string>>): string;
  /**
   * Makes one private copy.
   *
   * @param outputs - What `prepare` returned.
   * @param context - The scope the copy lives in and a cancellation signal.
   * @returns The outputs of the copy and how to remove it.
   */
  fork(
    outputs: Readonly<Record<string, string>>,
    context: { readonly scope: IsolationScope; readonly signal: AbortSignal },
  ): Promise<Fork>;
}
