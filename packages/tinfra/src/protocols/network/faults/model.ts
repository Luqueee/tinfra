import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { CheckContext, Fault } from '../../checks';

/** A request as a `when` sees it. */
export interface FaultRequest<Body = unknown> {
  readonly method: string;
  /** Without its query. */
  readonly path: string;
  readonly query: URLSearchParams;
  /** Names in lower case. */
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  /**
   * A copy of at most 1 MiB: parsed when it is JSON, text otherwise, `undefined` when there is
   * none. Reading a larger or compressed one throws, and nothing is broken.
   */
  readonly body: Body;
}

/** A route of a contract, such as `orders.createOrder`. */
export interface FaultOperation {
  readonly method: string;
  readonly path: string;
  readonly input?: { readonly body?: StandardSchemaV1 | undefined };
}

type FaultBody<Operation> = [Operation] extends [never]
  ? unknown
  : Operation extends { readonly input?: { readonly body?: infer Schema } }
    ? Schema extends StandardSchemaV1
      ? StandardSchemaV1.InferOutput<Schema>
      : unknown
    : unknown;

/** Whether a fault may act on a request. Only `true` selects it. */
export type FaultWhen<Body = unknown> = (
  request: FaultRequest<Body>,
  context: CheckContext,
) => boolean;

export interface HttpFaultsOptions {
  /** Tells which calls belong to a scenario. Without it, only a network used once can be broken. */
  readonly when?: FaultWhen;
}

/** The calls to break: a typed operation, or a method and a path such as `/orders/:id`. */
export type HttpFaultSelector<Name extends string = string, Operation = never> = (
  | { readonly operation: Operation; readonly method?: never; readonly path?: never }
  | { readonly operation?: never; readonly method?: string; readonly path?: string }
) & {
  /** Needed when the network has more than one service. */
  readonly service?: Name;
  /** Used instead of the `when` of `faults`. */
  readonly when?: FaultWhen<FaultBody<Operation>>;
};

/** What a fault saw when it acted. */
export interface HttpFaultSeen {
  readonly fault: 'loseReply' | 'unreachable' | 'respond' | 'latency';
  readonly service: string;
  readonly method: string;
  /** Without its query. */
  readonly path: string;
  /** What the service answered before its reply was lost. */
  readonly upstreamStatus?: number;
  /** How many calls the fault selected, broken or not. */
  readonly matches: number;
}

/** One fault, ready for a check or for `during`. */
export interface HttpFault extends Fault<HttpFaultSeen> {
  /**
   * Breaks calls only while `run` runs.
   *
   * @returns What `run` returned; it rejects when the fault could not act as declared.
   */
  during<T>(run: () => T): Promise<Awaited<T>>;
}

/** A selected fault, which still needs how often it acts. */
export interface HttpFaultChoice {
  /** Breaks the first call that qualifies, in each activation. */
  once(): HttpFault;
  /** Breaks every call that qualifies. */
  always(): HttpFault;
}

/** The faults of one network. By itself, what `check.resilience` explores. */
export interface HttpFaults<Name extends string = string> extends Fault<HttpFaultSeen> {
  /** The service does the work and its reply never arrives. */
  loseReply<const Operation extends FaultOperation = never>(
    selector: HttpFaultSelector<Name, Operation> & { readonly status?: number },
  ): HttpFaultChoice;
  /** The call never reaches the service. */
  unreachable<const Operation extends FaultOperation = never>(
    selector: HttpFaultSelector<Name, Operation>,
  ): HttpFaultChoice;
  /** The network answers instead of the service. */
  respond<const Operation extends FaultOperation = never>(
    selector: HttpFaultSelector<Name, Operation> & { readonly status: number },
  ): HttpFaultChoice;
  /** The call waits before it reaches the service. */
  latency<const Operation extends FaultOperation = never>(
    selector: HttpFaultSelector<Name, Operation> & { readonly delayMs: number },
  ): HttpFaultChoice;
}
