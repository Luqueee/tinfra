import { randomBytes } from 'node:crypto';
import { Cause, Effect, Exit } from 'effect';
import type { Fault, FaultArming } from '../../checks';
import { TinfraError } from '../../../runtime/errors';
import { blameCaller } from '../../../runtime/resources';
import type { Network } from '../model';
import type { Discovered } from './activation';
import { grantsOf } from './grant';
import { hostOf } from './host';
import type { FaultHost } from './host';
import type { HttpFault, HttpFaults, HttpFaultsOptions } from './model';
import type { HttpFaultSeen } from './model';
import { ruleOf } from './selector';
import type { Selector } from './selector';
import type { Rule } from './rule';

/** One activation around `run`, as the only submission. */
const around = <T>(host: FaultHost, rule: Rule, run: () => T) => {
  const arming: FaultArming = {
    id: `t${randomBytes(6).toString('hex')}`,
    signal: new AbortController().signal,
    admit: () => true,
  };
  return Effect.acquireUseRelease(
    Effect.sync(() => host.arm(rule, arming)),
    (armed) =>
      Effect.tryPromise({
        try: () => armed.submit(0, () => Promise.resolve(run())),
        catch: (error) => error,
      }).pipe(
        Effect.tap(() => Effect.promise(() => armed.release())),
        Effect.flatMap((result) => {
          const { injections, uncovered } = armed.report();
          if (!uncovered && injections.length > 0) return Effect.succeed(result);
          const why = uncovered ?? 'no call qualified';
          const message = `The fault did not act as declared: ${why}`;
          return Effect.fail(new TinfraError('scenario_failed', message));
        }),
      ),
    (armed) => Effect.promise(() => armed.release()),
  );
};

/** Refused here too, for whoever arms a fault without a check. */
function permitted(declared: Fault['declared']): void {
  if (declared?.refusal) throw new TinfraError('scenario_failed', declared.refusal);
}

function concrete(host: FaultHost, rule: Rule, declared?: Fault['declared']): HttpFault {
  const during = async <T>(run: () => T): Promise<Awaited<T>> => {
    const blame = blameCaller(during);
    permitted(declared);
    const exit = await Effect.runPromiseExit(around(host, rule, run));
    if (Exit.isSuccess(exit)) return exit.value;
    const thrown: unknown = Cause.squash(exit.cause);
    throw TinfraError.is(thrown) ? blame(thrown) : thrown;
  };
  return {
    ...(declared && { declared }),
    arm: async (arming) => {
      permitted(declared);
      return host.arm(rule, arming);
    },
    during,
  };
}

/** One fault per discovered call and way to break it. Losing the reply of a read adds nothing. */
const discovered =
  (host: FaultHost, { when }: HttpFaultsOptions, permits: Rule['permits']) =>
  (calls: readonly Discovered[]) =>
    calls.flatMap((call) => {
      const rule = { ...call, once: true, when, ...(permits && { permits }) };
      const reads = /^(?:GET|HEAD|OPTIONS)$/.test(call.method);
      const broken = [
        { ...rule, kind: 'unreachable' },
        ...(reads ? [] : [{ ...rule, kind: 'loseReply' } as const]),
        { ...rule, kind: 'respond', status: 503 },
      ] as const;
      // The route that was broken, and which of its calls from the second one on.
      const route = `${call.service} ${call.method} ${call.path}`;
      const which = call.turn ? ` #${call.turn + 1}` : '';
      return broken.map((one) => ({
        ...concrete(host, one),
        target: `${one.kind === 'respond' ? `${one.kind} ${one.status}` : one.kind} ${route}${which}`,
      }));
    });

/**
 * The HTTP faults of a network. Nothing is broken until a fault is armed, by a check or by
 * `during`.
 *
 * @remarks Preview: its API may change in a minor version.
 * @example
 * const lost = httpFaults(net).loseReply({ method: 'POST', path: '/charges' }).once();
 * await lost.during(() => pay());
 */
export function httpFaults<Name extends string>(
  net: Network<Name>,
  options: HttpFaultsOptions = {},
): HttpFaults<Name> {
  const host = hostOf(net);
  const { permits, declared } = grantsOf(net);
  const choose = (kind: HttpFaultSeen['fault'], selector: Selector) => {
    const rule = { ...ruleOf(kind, selector, host.services, options), permits };
    const grant = declared({ ...rule, once: true });
    return {
      once: () => concrete(host, { ...rule, once: true }, grant),
      always: () => concrete(host, { ...rule, once: false }, grant),
    };
  };
  const catalog: Rule = { kind: 'observe', once: false, when: options.when, permits };
  const grant = declared(catalog);
  return {
    ...(grant && { declared: grant }),
    arm: async (arming) => {
      permitted(grant);
      return host.arm(catalog, arming, discovered(host, options, permits));
    },
    loseReply: (selector) => choose('loseReply', selector),
    unreachable: (selector) => choose('unreachable', selector),
    respond: (selector) => choose('respond', selector),
    latency: (selector) => choose('latency', selector),
  };
}
