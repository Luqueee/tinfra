# Public API: tinfra/checks

<!-- Changes require maintainer review. -->

## Exports

```text
/**
 * Runs one step now. It fails by throwing or by returning anything but `true` or nothing. Its
 * failure is kept for the end, so the steps that follow run too.
 */
export type Step = (name: string, run: () => unknown) => Promise<void>;

/** What a check hands to each scenario, and what its faults may read about it. */
export interface CheckContext {
    readonly id: string;
    readonly signal: AbortSignal;
}

/**
 * The limits an author sets on a check, or a project or binding sets on every check that uses it.
 * The time is a duration: whoever spends it keeps its own monotonic deadline.
 */
export interface Budget {
    readonly maxScenarios?: number;
    readonly maxInjections?: number;
    readonly timeoutMs?: number;
}

export interface WithData<Data> extends CheckContext {
    readonly data: Data;
}

/** One submission as `retryOnce` and `verify` see it. Without a response there is no result. */
export type Attempt<Result, State = never> = {
    readonly durationMs: number;
} & Observed<State> & ({
    readonly kind: 'response';
    readonly result: Result;
} | {
    readonly kind: 'transport';
    readonly error: TransportError;
});

export type ScenarioResult = 'passed' | 'failed'
/** A small change of the input that the application refused. */
 | 'refused' | 'unproven' | 'interrupted' | 'not_started';

export interface Excuse {
    readonly scenario: string;
    /** What the application answered, and why it did not fail the check. */
    readonly answer: string;
    readonly fault: string;
}

export interface CheckEvidence {
    /** Every planned scenario. What discovery never reached is not listed, so there is no total. */
    readonly scenarios: readonly {
        readonly name: string;
        readonly result: ScenarioResult;
    }[];
    readonly injections: number;
    readonly excused: readonly Excuse[];
    readonly elapsedMs: number;
    /** Of the small changes: the same seed and input give the same ones. */
    readonly seed?: number;
}

export type CheckReport = CheckEvidence & ({
    readonly verdict: 'passed';
} | CheckFinding);

export interface Trace {
    readonly scenario: string;
    readonly attempts: readonly Observation[];
}

/** A check that did not pass, with what it found. */
export declare class CheckError extends TinfraError {
    #private;
    readonly report: CheckEvidence & CheckFinding;
    readonly cleanup: readonly unknown[];
    constructor(report: CheckEvidence & CheckFinding, message: string, { cleanup, traces }: Found, options?: ErrorOptions);
    /** Every attempt of each scenario that failed, for code to read. */
    get traces(): readonly Trace[];
}

/** The type of `check`. */
export interface Checks {
    /**
     * One submission, two in a row and two at once of the same intent, each on fresh data. `verify`
     * says what must hold. Every call of `run` must send the same write.
     *
     * @example
     * await check.idempotency({ given, run, read, verify: ({ state }) => state.orders === 1 });
     */
    readonly idempotency: <Input = undefined, Data = Input, Result = unknown, State = never, Seen = never>(scenario: IdempotencyScenario<Input, Data, Result, State, Seen>) => Promise<CheckReport>;
    /**
     * A healthy run of each case and then the same case under each fault. `retryOnce` says when the
     * client sends the same intent again, and then the client must end with an accepted answer.
     *
     * @example
     * await check.resilience({ faults: http.faults(net), given, run, verify });
     */
    readonly resilience: <Input = undefined, Data = Input, Result = unknown, State = never, Seen = never>(scenario: ResilienceScenario<Input, Data, Result, State, Seen>) => Promise<CheckReport>;
    /**
     * Two operations: one after the other in both orders, twice each, and then at once. Every run has
     * a new `id`. `given` creates the data of a run: make it fresh there, because without `given` the
     * runs share `input`. It fails when a pair leaves what neither order leaves, when `verify` does
     * not hold or when an operation crashes.
     *
     * @example
     * await check.concurrency({
     *   given: () => createTeam(['ana', 'bo']),
     *   run: { ana: ({ data }) => leave(data, 'ana'), bo: ({ data }) => leave(data, 'bo') },
     *   read: ({ data }) => members(data),
     *   verify: ({ state }) => state.length > 0,
     * });
     */
    readonly concurrency: <Input = undefined, Data = Input, Returns = Record<string, unknown>, State = unknown>(scenario: ConcurrencyScenario<Input, Data, Returns, State>) => Promise<CheckReport>;
    /**
     * Repeats `assertion` until it holds or the deadline passes. It fails by throwing or by returning
     * `false`.
     *
     * @example
     * await check.eventually(async () => (await count()) === 1, { timeoutMs: 5000 });
     */
    readonly eventually: (assertion: () => AssertionResult, options: EventuallyOptions) => Promise<void>;
    /**
     * Runs every step, also after one failed, and rejects at the end naming each failed step. A step
     * fails by throwing or by returning anything but `true` or nothing.
     *
     * @example
     * await check.sweep(async (step) => { await step('login', async () => {}); });
     */
    readonly sweep: (body: (step: Step) => unknown) => Promise<CheckReport>;
}

/**
 * The behaviour checks. Those that return a report reject with `CheckError` unless everything they
 * planned passed; one whose scenarios cannot be judged, as when its settings or its healthy run are
 * invalid, rejects with a `TinfraError` coded `scenario_failed`. `eventually` returns no report: it
 * rejects with a `TinfraError` coded `expectation_failed` when its assertion does not hold in time.
 */
export declare const check: Checks;

/** Why a check did not pass. */
export type CheckFinding = {
    readonly verdict: 'incomplete';
    readonly reason: string;
} | {
    readonly verdict: 'failed';
    readonly violations: readonly Readonly<Record<string, JsonValue>>[];
};
```

## Referenced, not exported

```text
export type AssertionResult = boolean | void | Promise<boolean | void>;

export interface EventuallyOptions {
    readonly timeoutMs: number;
    /** How long it must keep holding, sampled: nothing is known between two attempts. */
    readonly stableForMs?: number;
    readonly signal?: AbortSignal;
}

export type IdempotencyVerify<Result, State = never, Seen = never> = Repetitions<Result> & Observed<State> & {
    /** What the first injection saw. */
    readonly fault?: Seen;
};

export interface IdempotencyScenario<Input, Data, Result, State, Seen> extends Scenario<Input, Data, Result, State> {
    readonly faults?: Fault<Seen>;
    /**
     * What must hold: `true` or nothing passes and `false` fails, also through a promise. A block
     * without `return` passes, so enable the lint rule `no-unused-expressions` as an error.
     */
    readonly verify: (context: IdempotencyVerify<NoInfer<Result>, NoInfer<State>, NoInfer<Seen>>) => AssertionResult;
}

export interface Prepare<Input> extends CheckContext {
    readonly input: Input;
}

/** `state` is there only when the scenario has a `read`. */
export type Observed<State> = [State] extends [never] ? unknown : {
    readonly state: State;
};

export interface Scenario<Input, Data, Result, State> {
    /** One input. Without `given` it is the `data` of the scenario. */
    readonly input?: Input;
    /** Named inputs, instead of `input`. Each runs on its own, with its own id. */
    readonly cases?: Readonly<Record<string, Input>>;
    /** Creates the data of one scenario, before anything is injected. */
    readonly given?: (context: Prepare<Input>) => Data | Promise<Data>;
    readonly run: (context: WithData<NoInfer<Data>>) => Result | Promise<Result>;
    /** Observes what the calls left. */
    readonly read?: (context: WithData<NoInfer<Data>>) => State | Promise<State>;
    readonly budget?: Budget;
    /** Cancels the check. The one of a Tinfra test also carries the `limits` of its project. */
    readonly signal?: AbortSignal;
}

export type Repetitions<Result> = {
    readonly mode: 'single';
    readonly results: readonly [Result];
} | {
    readonly mode: 'sequential' | 'concurrent';
    readonly results: readonly [Result, Result];
};

export type History<Result, State = never> = readonly [Attempt<Result, State>] | readonly [Attempt<Result, State>, Attempt<Result, State>];

export type ResilienceVerify<Result, State = never, Seen = never> = {
    readonly attempts: History<Result, State>;
    /** The final result. */
    readonly result: Result;
    /** What the first injection saw. Absent in the control. */
    readonly fault?: Seen;
} & Observed<State>;

/** Small changes of each case, tried after the faults. */
export interface Vary {
    /** How many changes of each case at most. */
    readonly count: number;
    /** The same seed and input give the same changes. */
    readonly seed: number;
}

export interface ResilienceScenario<Input, Data, Result, State, Seen> extends Scenario<Input, Data, Result, State> {
    readonly faults: Fault<Seen>;
    /**
     * A conditional retry, asked once after the first attempt: only `true` sends the same intent
     * again. Declaring it also demands that the last attempt under each fault is accepted, also when
     * nothing was sent again. `attempts.length` in `verify` tells whether the retry happened.
     */
    readonly retryOnce?: (attempt: Attempt<NoInfer<Result>, NoInfer<State>>) => boolean;
    readonly vary?: Vary;
    /**
     * What must hold: `true` or nothing passes and `false` fails, also through a promise. A block
     * without `return` passes, so enable the lint rule `no-unused-expressions` as an error.
     */
    readonly verify: (context: ResilienceVerify<NoInfer<Result>, NoInfer<State>, NoInfer<Seen>>) => AssertionResult;
}

/** One submission as it happened, with the values of the test as they were. */
export type Observation = {
    readonly submission: number;
    readonly outcome: Outcome;
    readonly durationMs: number;
    /** What `read` returned after it, when it ran. */
    state?: unknown;
} & ({
    readonly result: unknown;
} | {
    readonly error: unknown;
});

interface Found {
    /** What could not be restored, beside the failure. */
    readonly cleanup: readonly unknown[];
    readonly traces: readonly Trace[];
}

export interface FaultArming extends CheckContext {
    /** Takes one injection from the budget; on `false` the fault applies nothing. */
    readonly admit: () => boolean;
}

/** One application of a fault. */
export type Injection<Seen = unknown> = {
    /** What was done and where, made of names and route templates only. */
    readonly label: string;
    /** What the fault observed, for the author's `verify`. */
    readonly seen: Seen;
} & ({
    /** It cut the submission's own connection, which also proves which one it reached. */
    readonly effect: 'cut';
    readonly submission: number;
} | {
    /**
     * `failed`: it failed a call. `held`: its delay still held one when the submission ended.
     * `applied`: neither, so it excuses nothing.
     */
    readonly effect: 'failed' | 'held' | 'applied';
    readonly submission: number | 'unproven';
});

export interface FaultReport<Seen = unknown> {
    readonly injections: readonly Injection<Seen>[];
    /** Why it cannot claim what it covers, such as a reused route without `when`: `incomplete`. */
    readonly uncovered?: string;
    /** The single faults a catalog derived from the calls it saw. */
    readonly found?: readonly (Fault<Seen> & {
        /** The call and the way that it breaks, which tells it from the others. */
        readonly target?: string;
    })[];
}

export interface ArmedFault<Seen = unknown> {
    /** Runs one submission, numbered from 0, so that injections can be attributed to it. */
    submit<T>(submission: number, run: () => Promise<T>): Promise<T>;
    report(): FaultReport<Seen>;
    /** Stops matching, settles what is pending and restores the route; rejects if it cannot. */
    release(): Promise<void>;
}

/** What a check needs from a fault, whatever disrupts and however. */
export interface Fault<Seen = unknown> {
    /** What the declarations behind it say. A check reads it before any work. */
    readonly declared?: {
        /** What the project and the bindings that it acts on cap. */
        readonly limits: readonly {
            readonly source: string;
            readonly budget: Budget;
        }[];
        /** It acts on a borrowed target, which generated input may not reach. */
        readonly borrowed: boolean;
        /** Why it may not act at all. */
        readonly refusal?: string | undefined;
    };
    arm(arming: FaultArming): Promise<ArmedFault<Seen>>;
}

/** The transport failures an adapter can tell apart. */
export type TransportCode = 'timeout' | 'connection_refused' | 'connection_lost' | 'dns';

/**
 * How one call ended, in terms no protocol owns. The kind also says who ended it: the other side
 * answered (`accepted`, `refused`, `crashed`), the call's own deadline or connection did
 * (`transport`), or the caller's signal did (`cancelled`, which is no result at all).
 */
export type Outcome = {
    /** What it got, made of names and codes only, never of a body, a header or a status text. */
    readonly label: string;
} & ({
    readonly kind: 'accepted';
} | {
    readonly kind: 'refused';
}
/** `failedDependency`: the answer blames something behind it, so a fault there may excuse it. */
 | {
    readonly kind: 'crashed';
    readonly failedDependency: boolean;
} | {
    readonly kind: 'transport';
    readonly code: TransportCode;
} | {
    readonly kind: 'cancelled';
} | {
    readonly kind: 'unclassified';
});

/**
 * What an adapter puts on a result or an error that it creates, so that the checks read it without
 * knowing the protocol. A value without it is read as it is: a Fetch `Response`, alone or as
 * `response`, by its status.
 */
export interface Classified {
    readonly '~outcome': Outcome;
}

/** The error an adapter throws when there was no response. */
export type TransportError = Error & Classified & {
    readonly code: TransportCode;
    readonly cause: unknown;
    /** What the adapter observed, not a claim about whether a write took effect. */
    readonly phase?: 'dns' | 'connect' | 'before_response';
};

/** The two operations by name, each with the type of what it returns. */
export type PairRun<Data, Returns> = {
    readonly [Name in keyof Returns]: (context: WithData<Data>) => Returns[Name] | Promise<Returns[Name]>;
};

export type PairContext<Data, Returns> = WithData<Data> & {
    readonly results: Readonly<Returns>;
};

/** What `verify` of a concurrency check judges. */
export interface Judged<Returns, State> {
    readonly results: Readonly<Returns>;
    /** What `read` returned. */
    readonly state: State;
}

export interface ConcurrencyScenario<Input, Data, Returns, State> extends Pick<Scenario<Input, Data, never, never>, 'input' | 'cases' | 'given' | 'budget' | 'signal'> {
    /** The two operations, by name. */
    readonly run: PairRun<NoInfer<Data>, Returns>;
    /** Observes what the two operations left, and what of their answers must be as in an order. */
    readonly read: (context: PairContext<NoInfer<Data>, NoInfer<Returns>>) => State | Promise<State>;
    /**
     * What must hold after each order and after each pair, whatever the orders leave: `true` or
     * nothing passes and `false` fails, also through a promise. A block without `return` passes, so
     * enable the lint rule `no-unused-expressions` as an error.
     */
    readonly verify?: (context: Judged<NoInfer<Returns>, NoInfer<State>>) => AssertionResult;
    /** Injected the same way into the orders and into the pairs. */
    readonly faults?: Fault;
    /** How many times each case tries both at once. Default: 100. */
    readonly attempts?: number;
}

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

/**
 * The base of every error that Tinfra exports, with a stable machine-readable code and an optional
 * original cause. Recognize one with `TinfraError.is`, or with `is` of its class.
 *
 * @remarks Codes of the environment include `resource_failed`, `dependency_cycle`, `timeout`,
 * `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `check_failed`, `check_incomplete`, `neither_order`, `operation_crashed` and
 * `unreachable_address`. Protocol,
 * database and import errors use `http_status`, `http_validation`, `http_parse`, `grpc_status`,
 * `constraint_violation`, `invalid_compose`, `invalid_contract` and `invalid_descriptor`;
 * `SourceError`, `ProjectError` and `ComponentError` have several each.
 */
export declare class TinfraError extends Error {
    readonly code: string;
    /**
     * Whether `value` is an error of this class, also one made by another installed copy of Tinfra.
     * A subclass of your own recognizes only its own errors. Never throws, whatever was thrown.
     * @param value - Anything, usually a caught value.
     */
    static is<T extends TinfraError>(this: {
        readonly prototype: T;
    }, value: unknown): value is T;
    /**
     * Creates an error with its code, message and standard error options.
     * @param code - Stable snake_case identifier.
     * @param message - Human-readable explanation.
     * @param options - Standard error options, including the original cause.
     */
    constructor(code: string, message: string, options?: ErrorOptions);
}
```
