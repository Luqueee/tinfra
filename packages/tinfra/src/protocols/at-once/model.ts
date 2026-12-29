/**
 * Two operations to send at the same time, and how to see what they left.
 *
 * @remarks Preview: its API may change in a minor version.
 * @typeParam Given - What `given` returns; `undefined` without it.
 */
export interface AtOnceScenario<Given = undefined> {
  /** Creates the data that both operations touch. It is called with a new `id` for each attempt. */
  readonly given?: (id: string) => Given | Promise<Given>;
  /** Exactly two operations, by name. One is refused when it throws or returns a `Response`, or the answer of a typed client, that is not `ok`. */
  readonly run: Readonly<Record<string, (id: string, data: NoInfer<Given>) => unknown>>;
  /**
   * What a user can see of that data afterwards. It is called as soon as both operations have
   * answered: if the application finishes its work later, wait for that work here.
   */
  readonly read: (id: string, data: NoInfer<Given>) => unknown;
  /** How many times to try both at once. Default: 100. */
  readonly tries?: number;
  /**
   * An operation crashes when it gets a status of 500 or more, or when `fetch` gets no answer and
   * throws a `TypeError`. A crash fails the test, even if the result is right. Set `true` if your
   * application is expected to crash, for example on a conflict. A crash is then a refusal like
   * any other. Default: `false`.
   */
  readonly allowCrashes?: boolean;
  /** Stops the attempts, for example when the test times out. */
  readonly signal?: AbortSignal;
}

/**
 * A scenario without its types of data: method syntax lets every `AtOnceScenario` be one.
 */
export interface Script {
  given?(id: string): unknown;
  readonly run: Readonly<Record<string, Script['read']>>;
  read(id: string, data: unknown): unknown;
  readonly tries?: number;
  readonly allowCrashes?: boolean;
}

export type Operations = readonly (readonly [name: string, operation: Script['read']])[];

/** The id and the data of one attempt. */
export interface Round {
  readonly id: string;
  readonly data: unknown;
}

/** What one operation got. */
export interface Reply {
  readonly name: string;
  readonly ok: boolean;
  /** The application failed: a status of 500 or more, or no answer. */
  readonly crashed: boolean;
  /** `got 200`, `got ok` or `threw: ...`. */
  readonly said: string;
  readonly cause?: unknown;
}

/** What `read` returned, or what it threw. */
export type Seen =
  | { readonly value: unknown; readonly error?: undefined }
  | { readonly error: { readonly said: string; readonly cause: unknown } };

export interface Outcome {
  /** The names of the operations that the application accepted. */
  readonly accepted: readonly string[];
  readonly read: unknown;
}

/** What one operation after the other leaves. */
export interface Serial {
  /** The names of the operations, first to last. */
  readonly order: readonly string[];
  readonly outcome: Outcome;
}

/** An attempt that no order explains. */
export interface Broken {
  readonly attempt: number;
  readonly tries: number;
  readonly id: string;
  readonly replies: readonly Reply[];
  /** What the refused operations got when they were sent once more. */
  readonly again: readonly Reply[];
  readonly got: Outcome | { readonly threw: string };
}
