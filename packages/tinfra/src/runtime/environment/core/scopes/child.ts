import { Effect, Scope } from 'effect';
import { TinfraError } from '../../../errors';
import { cleanupDeadline } from '../../../resources';
import { scopedPlan, scopedResources } from '../hosting';
import { attempt, run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment, rank } from '../state';
import { closeFailed, fill, runOpening, undoing } from './open';
import type { Child, Open, Values } from './open';
import type { Deadline } from '../../types';
import { enterResources } from './scoped-resources';

function checkChild(parent: Open, kind: 'suite' | 'test', names: readonly string[]) {
  if (rank[kind] <= rank[parent.kind])
    throw new TinfraError(
      'scope_violation',
      `A ${kind} scope cannot be opened inside a ${parent.kind} scope`,
    );
  // A scope that a death closed fails with that death, not with the fact that it is closing.
  const death = parent.owner.death();
  if (death) throw death;
  if (parent.ending)
    throw new TinfraError(
      'scope_violation',
      `A ${kind} scope cannot be opened inside a ${parent.kind} scope that is closing or closed`,
    );
  const needed = closure(parent.state, names);
  for (const name of needed.values) {
    const entry = parent.state.entries.get(name);
    // What the session shares is opened on demand; a suite value only by the suite that names it.
    const suiteValue = entry?.kind === 'value' && entry.scope === 'suite' && kind === 'test';
    if (suiteValue && !parent.all.has(name))
      throw new TinfraError(
        'scope_violation',
        `Binding "${name}" (${entry.scope}) was not opened by an enclosing scope; add it to its names`,
      );
  }
  return needed;
}

const noop = () => {};

/**
 * Makes `parent` own a child from before anything of it exists: closing the parent cancels the
 * opening and waits for it, no longer than its deadline, before releasing what the child uses.
 */
function holding(parent: Open, lifetime: Lifetime, cancel: AbortController) {
  let over: () => void = noop;
  const settled = new Promise<void>((resolve) => (over = resolve));
  let waited: Promise<void> | undefined;
  const child: Child = {
    get closing() {
      return waited !== undefined;
    },
    close(_options, deadline = lifetime.deadline) {
      const reason = 'The enclosing scope closed while this one was opening';
      // First: what an abort listener registers must already count against this deadline.
      lifetime.deadline = deadline;
      cancel.abort(new TinfraError('scope_violation', reason));
      // How the opening ends is told to whoever asked for it; here it is only waited for.
      waited ??= run(
        deadline
          .run('A scope still opening', () => settled)
          .pipe(Effect.mapError((cause) => new SessionError({ cause }))),
      );
      return waited;
    },
  };
  parent.children.add(child);
  return (opening: Promise<Open>) =>
    opening.finally(() => {
      parent.children.delete(child);
      over();
    });
}

interface Opening {
  readonly kind: 'suite' | 'test';
  readonly names: readonly string[];
  readonly lifetime: Lifetime;
}

/** Builds in `lifetime` what a child has of its own. */
function building(
  parent: Open,
  { kind, names, lifetime }: Opening,
  needed: ReturnType<typeof closure>,
) {
  const { state, owner } = parent;
  return Effect.gen(function* () {
    // Its owner opens what the session shares, also when a child is the first to ask.
    yield* attempt(() => owner.get(names));
    // What an enclosing scope has of its own replaces what the session shares.
    const all: Values = new Map([...owner.all, ...parent.all]);
    const outputs = { ...owner.outputs, ...parent.outputs };
    const plan = scopedPlan(environment(state), needed.resources);
    const parts = { kind, state, all, names, lifetime, parent, owner, plan, outputs };
    const resources = scopedResources(plan, needed.resources);
    const opening = Effect.gen(function* () {
      yield* enterResources(
        { ...parts, resources: plan.resources },
        { ...resources, clients: needed.resources },
      );
      return yield* fill(parts, needed.values);
    });
    return yield* undoing(lifetime, opening);
  });
}

/** A suite or test scope inside `parent`: builds only the values of its own kind. */
export async function openChild(
  parent: Open,
  kind: 'suite' | 'test',
  names: readonly string[],
  // `deadline` is that of a cleanup already under way, which a failure here is part of.
  options: { readonly signal?: AbortSignal | undefined; readonly deadline?: Deadline } = {},
): Promise<Open> {
  const needed = checkChild(parent, kind, names);
  const cancel = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, cancel.signal]) : cancel.signal;
  const lifetime: Lifetime = {
    scope: Scope.makeUnsafe(),
    errors: [],
    deadline: options.deadline ?? cleanupDeadline(parent.state.cleanupTimeoutMs),
    cancelled: signal,
  };
  const hold = holding(parent, lifetime, cancel);
  const program = building(parent, { kind, names, lifetime }, needed);
  return hold(
    runOpening(program, lifetime.errors, signal).then((open) => {
      if (!cancel.signal.aborted) return open;
      // The parent began closing as this one finished: what it did not take is released here.
      return closeFailed(cancel.signal.reason, async () => {
        if (!open.closing) await open.close(undefined, lifetime.deadline);
      });
    }),
  );
}
