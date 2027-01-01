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

/** What selects the calls of one operation, such as one declared with `http.define`. */
type Route = {
  readonly method: string;
  readonly path: string;
  // Every location: an input without a body shares no property with `{ body? }` and would not fit.
  readonly input?: {
    readonly path?: unknown;
    readonly query?: unknown;
    readonly headers?: unknown;
    readonly body?: StandardSchemaV1 | undefined;
  };
};

type FaultBody<Operation> = [Operation] extends [never]
  ? unknown
  : Operation extends {
        readonly input?: { readonly body?: infer Schema extends StandardSchemaV1 | undefined };
      }
    ? Schema extends StandardSchemaV1
      ? StandardSchemaV1.InferOutput<Schema>
      : unknown
    : unknown;

/** Whether a fault may act on a request. Only `true` selects it. */
export type FaultWhen<Body = unknown> = (
  request: FaultRequest<Body>,
  context: CheckContext,
) => boolean;

export type HttpFaultsOptions = {
  /** Tells which calls belong to a scenario. Without it, only a network used once can be broken. */
  readonly when?: FaultWhen;
};

/** The calls to break: an operation of `http.define`, or a method and a path like `/orders/:id`. */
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
type Choice = {
  /** Breaks the first call that qualifies, in each activation. */
  once(): HttpFault;
  /** Breaks every call that qualifies. */
  always(): HttpFault;
};

/** The faults of one network. By itself, what `check.resilience` explores. */
export interface HttpFaults<Name extends string = string> extends Fault<HttpFaultSeen> {
  /** The service does the work and its reply never arrives. */
  loseReply<const Operation extends Route = never>(
    selector: HttpFaultSelector<Name, Operation> & { readonly status?: number },
  ): Choice;
  /** The call never reaches the service. */
  unreachable<const Operation extends Route = never>(
    selector: HttpFaultSelector<Name, Operation>,
  ): Choice;
  /** The network answers instead of the service. */
  respond<const Operation extends Route = never>(
    selector: HttpFaultSelector<Name, Operation> & { readonly status: number },
  ): Choice;
  /** The call waits before it reaches the service. */
  latency<const Operation extends Route = never>(
    selector: HttpFaultSelector<Name, Operation> & { readonly delayMs: number },
  ): Choice;
}
