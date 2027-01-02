import type { Scenario, Settings, WithData } from '../engine/model';
import type { Fault } from '../fault';

type Shared = Settings & Pick<Scenario<never, never, never, never>, 'budget' | 'signal'>;

/** The two operations by name, each with the type of what it returns. */
export type PairRun<Data, Returns> = {
  readonly [Name in keyof Returns]: (
    context: WithData<Data>,
  ) => Returns[Name] | Promise<Returns[Name]>;
};

export type PairContext<Data, Returns> = WithData<Data> & { readonly results: Readonly<Returns> };

export interface ConcurrencyScenario<Input, Data, Returns, State>
  extends Shared, Required<Pick<Scenario<Input, Data, never, never>, 'cases' | 'given'>> {
  readonly run: PairRun<NoInfer<Data>, Returns>;
  /** Observes what the two operations left, and what of their answers must be as in an order. */
  readonly read: (context: PairContext<NoInfer<Data>, NoInfer<Returns>>) => State | Promise<State>;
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
  extends Shared, Required<Pick<Scenario<Input, Data, never, never>, 'cases' | 'given'>> {
  readonly run: object;
  read(context: PairContext<Data, Record<string, unknown>>): State | Promise<State>;
  readonly faults?: Fault;
  readonly attempts?: number;
}

export type Operation<Data> = (context: WithData<Data>) => unknown;
