import type { Input } from '../../runtime/resources';

/** Options of `network`. */
export interface NetworkOptions<Name extends string = string> {
  /**
   * The services your application calls, by name: the local address of a running one (as text, or
   * read from another resource with `ref` or `template`), or a function that plays its part.
   */
  readonly services?: Readonly<
    Record<Name, Input | ((request: Request) => Response | Promise<Response>)>
  >;
  /** Fixed ports, for an application that already has its addresses. */
  readonly ports?: Partial<Readonly<Record<NoInfer<Name>, number>>>;
  /** Where to listen. Default: `127.0.0.1`. `0.0.0.0` also lets containers and other machines in. */
  readonly host?: string;
}

/** One of the declared services. */
export type NetworkService = NonNullable<NetworkOptions['services']>[string];

/**
 * What the client does and what must be true in the end.
 *
 * @remarks Every attempt gets a new `id`, the same when its client tries again: send it to your
 * application to find later what belongs to the attempt.
 * @typeParam Data - The example or the variants.
 * @typeParam Given - What `given` returns; without it, `Data`.
 */
export interface SurvivalScenario<Data = undefined, Given = Data> {
  /** Normal data. Small changes to it are tried too: one number, text, boolean or list at a time. */
  readonly example?: Data;
  /** How many small changes to try. Default: 100. */
  readonly changes?: number;
  /** Repeats the small changes of an earlier report. Default: a different one each time. */
  readonly seed?: number;
  /** More data to try, by name. */
  readonly variants?: Readonly<Record<string, Data>>;
  /** Creates what must exist before. Nothing is broken here. */
  readonly given?: (id: string, data: Data) => Given | Promise<Given>;
  /** What the client does. Throwing, or a `Response` or typed client answer that is not `ok`, means that it saw an error. */
  readonly run: (id: string, data: NoInfer<Given>) => unknown;
  /** What must be true in the end. Throw or return `false` when it is not. */
  readonly check: (id: string, data: NoInfer<Given>) => unknown;
  /**
   * Lets `twice at once` pass when a client gets a status of 500 or more, or no answer, and `check`
   * holds. Default: `false`. A small change that crashes the application still breaks.
   */
  readonly allowCrashes?: boolean;
  /**
   * How long your application may take to recover, in milliseconds. Default: 5000. A lower value is
   * faster, but misses what the application does later than that.
   */
  readonly patience?: number;
  /** Stops trying when it aborts; pass the one of your test. */
  readonly signal?: AbortSignal;
}

/** One thing that was tried. */
export interface SurvivalTry {
  /** `example`, the name of the variant, or the small change: `total: 0`. */
  readonly variant: string;
  /** The small change to the example, if there was one. */
  readonly change?: {
    /** `items.0.price`, or empty when the example is a single value. */
    readonly field: string;
    readonly from: unknown;
    readonly to: unknown;
  };
  /** Absent when only the data changed. */
  readonly fault?: 'twice at once' | 'unreachable' | 'reply lost' | 'error 503';
  /** The call that was broken, if there was one. */
  readonly call?: {
    readonly service: string;
    /** The method and the path with its identifiers replaced: `POST /orders/:id/pay`. */
    readonly operation: string;
    /** 0 for the first call like this one in an attempt, 1 for the second. */
    readonly turn: number;
  };
  /**
   * `refused`: the application did not accept the changed data, which is not a failure. `skipped`: the
   * variant in `like` makes the same call and tried it. `missed`: the call to break did not happen
   * again. The last two were not tried.
   */
  readonly result: 'passed' | 'broken' | 'refused' | 'skipped' | 'missed';
  readonly like?: string;
  /** What was wrong, usually in the words of `check`, when the result is `broken`. */
  readonly wrong?: string;
  /** What each client saw, in order: a status, `ok` or the message of an error. */
  readonly clients: readonly string[];
}

/** Everything that `survives` tried. As text, a table and an explanation of what broke. */
export interface SurvivalReport {
  readonly tries: readonly SurvivalTry[];
  readonly broken: readonly SurvivalTry[];
  /** How long it all took, in whole milliseconds. */
  readonly durationMs: number;
  /** Pass it to `survives` to repeat the same small changes. Absent when there were none. */
  readonly seed?: number;
  toString(): string;
}

/** Local addresses in front of your services, which can break the calls that go through them. */
export interface Network<Name extends string = string> extends AsyncDisposable {
  /** Give these to your application instead of the real addresses. */
  readonly url: Readonly<Record<Name, string>>;
  /**
   * Runs the scenario, then repeats it with two clients at once, breaking one call at a time and with
   * small changes to the example.
   *
   * @returns What was tried, when nothing broke; otherwise it rejects with `Fragile`.
   * @remarks It takes longer than the default timeout of most test runners: raise it.
   */
  survives<Data = undefined>(
    scenario: SurvivalScenario<Data> & { readonly given?: undefined },
  ): Promise<SurvivalReport>;
  // `never`: until `given` is inferred, `unknown` would rule out a `check` that is already typed.
  survives<Given = never, Data = undefined>(
    scenario: SurvivalScenario<Data, Given> &
      Required<Pick<SurvivalScenario<Data, Given>, 'given'>>,
  ): Promise<SurvivalReport>;
  /** Stops a running scenario and frees the ports. */
  close(): Promise<void>;
}

/** Any scenario, once its types have been checked. Methods, so that every scenario fits. */
export interface Script {
  readonly example?: unknown;
  readonly changes?: number;
  readonly seed?: number;
  readonly variants?: Readonly<Record<string, unknown>>;
  given?(id: string, data: unknown): unknown;
  run(id: string, data: unknown): unknown;
  check(id: string, data: unknown): unknown;
  readonly allowCrashes?: boolean;
  readonly patience?: number;
  readonly signal?: AbortSignal;
}
