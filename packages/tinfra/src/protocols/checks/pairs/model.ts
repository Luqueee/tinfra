import type { AssertionResult } from '../assertion/eventually';
import type { Prepare, Scenario, Settings, WithData } from '../engine/model';
import type { Fault } from '../fault';

/** The two operations by name, each with the type of what it returns. */
export type PairRun<Data, Returns> = {
  readonly [Name in keyof Returns]: (
    context: WithData<Data>,
  ) => Returns[Name] | Promise<Returns[Name]>;
};

export type PairContext<Data, Returns> = WithData<Data> & { readonly results: Readonly<Returns> };

/** What `verify` of a concurrency check judges. */
export interface Judged<Returns, State> {
  readonly results: Readonly<Returns>;
  /** What `read` returned. */
  readonly state: State;
}

export interface ConcurrencyScenario<Input, Data, Returns, State> extends Pick<
  Scenario<Input, Data, never, never>,
  'input' | 'cases' | 'given' | 'budget' | 'signal'
> {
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

/**
 * A scenario without the types of its operations: method syntax lets every `ConcurrencyScenario`
 * be one.
 */
export interface PairScript<Input, Data, State>
  extends
    Settings,
    Pick<Scenario<Input, Data, never, never>, 'input' | 'cases' | 'budget' | 'signal'> {
  given?(context: Prepare<Input>): Data | Promise<Data>;
  readonly run: object;
  read(context: PairContext<Data, Record<string, unknown>>): State | Promise<State>;
  verify?(context: Judged<Record<string, unknown>, State>): AssertionResult;
  readonly faults?: Fault;
  readonly attempts?: number;
}

/** A script with what may be left out filled in. */
export interface ReadyScript<Input, Data, State> extends PairScript<Input, Data, State> {
  given(context: Prepare<Input>): Data | Promise<Data>;
}

export type Operation<Data> = (context: WithData<Data>) => unknown;
