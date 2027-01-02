import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect } from 'effect';
import { attempt, cancellable, run } from '../driver';
import type { ExchangeCapture, ExchangeEnd } from '../driver';
import { reserve } from './budget';
import { decode, metadata, type Contract } from './decode';
import { captureLimits } from './limits';
import { claim, selector } from './match';
import type { BrowserAction, BrowserObserver, ObserveOptions, WebOperation } from './types';
import { ObservationWindow, type Expected } from './window';

/** The page an observation belongs to. */
export interface ObservedTarget {
  readonly capture: ExchangeCapture | undefined;
  /** The origin requests are expected on, unless `match.origin` names another. */
  readonly origin: string;
}

type Options = ObserveOptions & {
  readonly capture?: 'metadata';
  readonly request?: { readonly body: StandardSchemaV1 };
};
type Operations = WebOperation | Readonly<Record<string, WebOperation>>;
type Slot = Expected & Contract;
type Named = readonly [string, WebOperation];

const isOperation = (value: Operations): value is WebOperation =>
  typeof value.method === 'string' && typeof value.path === 'string';

function slot(target: ObservedTarget, [name, operation]: Named, options: Options): Slot {
  const requestBody = options.request?.body;
  return {
    subject: `${name}${operation.method} ${operation.path}`,
    operation,
    selector: selector(operation, target.origin, options.match),
    request: requestBody !== undefined,
    response: options.capture !== 'metadata',
    ...(requestBody ? { requestBody } : {}),
  };
}

function capable(target: ObservedTarget, slots: readonly Slot[]): ExchangeCapture {
  const { capture } = target;
  if (!capture) throw new Error('observe: this driver cannot observe browser exchanges');
  const missing = (['request', 'response'] as const).filter(
    (direction) => !capture.bodies[direction] && slots.some((one) => one[direction]),
  );
  if (missing.length)
    throw new Error(
      `observe: this browser cannot bound ${missing.join(' and ')} bodies; capture: 'metadata' reads none`,
    );
  return capture;
}

/** Takes the selectors and the bytes of an observation before its action may run. */
function admit(target: ObservedTarget, slots: readonly Slot[]) {
  const capture = capable(target, slots);
  const release = claim(
    target,
    slots.map((one) => one.selector),
  );
  const bodies = slots.reduce((sum, one) => sum + Number(one.request) + Number(one.response), 0);
  try {
    const free = reserve(bodies * captureLimits.maxBodyBytes);
    return { capture, release: () => (release(), free()) };
  } catch (error) {
    release();
    throw error;
  }
}

function decodeAll(slots: readonly Slot[], ends: readonly ExchangeEnd[]) {
  return Effect.forEach(slots, (one, at) =>
    attempt(async () => {
      const end = ends[at];
      if (!end) throw new Error(`observe: no exchange for ${one.subject}`);
      return one.response ? decode(one, end, captureLimits.maxBodyBytes) : metadata(end);
    }),
  );
}

interface Call {
  readonly slots: readonly Slot[];
  readonly action: BrowserAction;
  readonly options: Options;
}

async function observed(target: ObservedTarget, { slots, action, options }: Call) {
  const { signal, timeoutMs = captureLimits.timeoutMs } = options;
  signal?.throwIfAborted();
  const { capture, release } = admit(target, slots);
  const window = new ObservationWindow(slots);
  const program = window.collect(capture, action).pipe(
    Effect.andThen((ends) => decodeAll(slots, ends)),
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => {
        const waiting = window.missing() || 'the action or the validation';
        const error = new Error(
          `observe: ${waiting} did not complete within ${timeoutMs}ms${window.elsewhere()}`,
        );
        error.name = 'TimeoutError';
        return Effect.fail(error);
      },
    }),
    Effect.ensuring(Effect.sync(release)),
  );
  return reported(window, run(signal ? cancellable(program, signal) : program));
}

/** A capture that could not be released fails the observation, after what had failed already. */
async function reported<A>(window: ObservationWindow, observing: Promise<A>): Promise<A> {
  const message = 'observe: the capture could not be released';
  const result = await observing.catch((error: unknown) => {
    if (!window.unreleased.length) throw error;
    throw new AggregateError([error, ...window.unreleased], `${message}, after a failure`, {
      cause: error,
    });
  });
  if (window.unreleased.length) throw new Error(message, { cause: window.unreleased[0] });
  return result;
}

/** `observe` for one page; observations of the same page exclude each other's requests. */
export function observer(target: ObservedTarget): BrowserObserver;
export function observer(target: ObservedTarget) {
  return {
    async observe(operations: Operations, action: BrowserAction, options: Options = {}) {
      if (isOperation(operations)) {
        const slots = [slot(target, ['', operations], options)];
        const [result] = await observed(target, { slots, action, options });
        return result;
      }
      // Read once: the action may change the map.
      const named = Object.entries(operations);
      const slots = named.map(([key, operation]) =>
        slot(target, [`"${key}" `, operation], options),
      );
      if (!slots.length) throw new TypeError('observe: the map of operations is empty');
      const results = await observed(target, { slots, action, options });
      return Object.fromEntries(named.map(([key], at) => [key, results[at]]));
    },
  };
}
