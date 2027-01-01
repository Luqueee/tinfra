import type { IncomingMessage, ServerResponse } from 'node:http';
import { Deferred, Effect } from 'effect';
import type { Activation, Applied, Selected } from '../faults/activation';
import { copied, requestOf } from './copy';
import type { Copy } from './copy';
import type { Service, Tap } from './service';

interface Carried {
  readonly service: Service;
  readonly armed: Activation;
  readonly selected: Selected;
  readonly copy: Copy | undefined;
  readonly incoming: IncomingMessage;
  readonly outgoing: ServerResponse;
  /** Says that the reply is about to be cut by the fault. */
  readonly cutting: () => void;
}

/** Whether `when`, if there is one, selects the call. */
const judged = ({ selected, copy, incoming }: Carried) =>
  copy
    ? Effect.map(
        Effect.promise(() => copy.ready),
        (request) => request !== undefined && selected.passes(() => request),
      )
    : Effect.sync(() => selected.passes(() => requestOf(incoming)));

const forward = ({ service, copy, incoming, outgoing }: Carried, tap: Tap = {}) =>
  service.stream(incoming, outgoing, { ...tap, ...(copy && { body: copy.body }) });

/** Streams the call, and loses its reply once the service has given it. */
function losing(carried: Carried) {
  const { armed, selected } = carried;
  const lost = Deferred.makeUnsafe<void>();
  const matched = Effect.runPromise(
    Effect.raceFirst(judged(carried), Effect.as(Deferred.await(armed.released), false)),
  );
  const lose = async (status: number) => {
    const applied = (await matched) ? selected.take(status) : undefined;
    if (!applied) return undefined;
    Deferred.doneUnsafe(lost, Effect.void);
    carried.cutting();
    return applied.settle;
  };
  const abandoned = Effect.andThen(Deferred.await(lost), Deferred.await(armed.cutoff));
  return Effect.raceFirst(forward(carried, { lose }), abandoned);
}

/** Holds the call. A caller that leaves in the meantime never reaches the service. */
const delayed = (carried: Carried, applied: Applied) =>
  Effect.gen(function* () {
    const { armed, selected, incoming } = carried;
    const { socket } = incoming;
    socket.once('close', applied.left);
    const wait = Effect.sleep(selected.rule.delayMs ?? 0);
    yield* Effect.raceFirst(wait, Deferred.await(armed.released));
    socket.off('close', applied.left);
    applied.settle();
    if (!socket.destroyed) yield* forward(carried);
  });

/** What happens to a selected call before it reaches the service. */
function broken(carried: Carried, applied: Applied) {
  const { selected, incoming, outgoing } = carried;
  const { kind, status = 503 } = selected.rule;
  if (kind === 'latency') return delayed(carried, applied);
  return Effect.sync(() => {
    if (kind === 'unreachable') {
      carried.cutting();
      incoming.socket.destroy();
      return;
    }
    incoming.resume();
    outgoing.writeHead(status, { 'content-type': 'application/json', 'content-length': 2 });
    outgoing.end('{}');
  });
}

const before = (carried: Carried) =>
  Effect.gen(function* () {
    const { armed, selected, copy, incoming, outgoing } = carried;
    // The body is needed to decide, and no service is there yet to ask for it.
    if (copy && incoming.headers.expect !== undefined) {
      outgoing.writeContinue();
      delete incoming.headers.expect;
    }
    const released = Effect.as(Deferred.await(armed.released), false);
    const matched = yield* Effect.raceFirst(judged(carried), released);
    // Gone while the body was read: there is no one left to forward for.
    if (incoming.socket.destroyed) return;
    const applied = matched ? selected.take() : undefined;
    yield* applied ? broken(carried, applied) : forward(carried);
  });

/**
 * Tells the fault of a reply that the proxy cut for a reason of its own, as when the service drops
 * the connection: the caller cannot tell it from a cut of the fault. Returns how to say that the
 * cut is the fault's.
 */
function watch(
  name: string,
  armed: Activation,
  [{ socket }, outgoing]: readonly [IncomingMessage, ServerResponse],
) {
  let injected = false;
  outgoing.once('close', () => {
    const callerLeft = socket.readableEnded || socket.errored !== null;
    if (!outgoing.writableFinished && !injected && !callerLeft) armed.dropped.add(name);
  });
  return () => {
    injected = true;
  };
}

/** One call while a fault is armed. What it does not select is streamed and never read. */
export const faulted = (
  name: string,
  service: Service,
  armed: Activation,
  [incoming, outgoing]: readonly [IncomingMessage, ServerResponse],
) =>
  Effect.suspend(() => {
    const { method = 'GET', url = '/' } = incoming;
    const cutting = watch(name, armed, [incoming, outgoing]);
    const selected = armed.select({ service: name, method, url });
    if (!selected) return service.stream(incoming, outgoing);
    const { kind, when } = selected.rule;
    const copy = when ? copied(incoming) : undefined;
    const carried = { service, armed, selected, copy, incoming, outgoing, cutting };
    if (kind === 'loseReply') return losing(carried);
    if (kind !== 'observe') return before(carried);
    const both = [forward(carried), judged(carried)] as const;
    return Effect.asVoid(Effect.all(both, { concurrency: 'unbounded' }));
  });
