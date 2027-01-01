import { Effect, Scope } from 'effect';
import { TinfraError } from '../../../errors';
import { cleanupDeadline } from '../../../resources';
import { scopedPlan, scopedResources } from '../hosting';
import type { ScopedPlan } from '../hosting';
import { attempt, run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment, rank } from '../state';
import { assemble, build, closeFailed, runOpening, undoing } from './open';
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
function holding<A = Open>(parent: Open, lifetime: Lifetime, cancel: AbortController) {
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
  return (opening: Promise<A>) =>
    opening.finally(() => {
      parent.children.delete(child);
      over();
    });
}

/** What a child holds of its own, which grows when it is asked for more. */
interface Own {
  readonly parent: Open;
  readonly kind: 'suite' | 'test';
  readonly lifetime: Lifetime;
  readonly all: Values;
  readonly outputs: Record<string, Readonly<Record<string, string>>>;
  /** The bindings the scope has what it needs of. */
  readonly ready: Set<string>;
  /** What failed stays failed: the next one to ask does not repeat it. */
  readonly failed: Map<string, unknown>;
  /** What is done already, also in a request that failed later. */
  readonly forked: Set<string>;
  /** The bindings whose client of this test it already has. */
  readonly testClients: Set<string>;
}

/** Where `extend` finds the scope it belongs to. */
interface Self {
  open?: Open;
}

/** Takes from the enclosing scopes what they have of `names`; theirs replaces what the session shares. */
function inherit({ parent, all, outputs }: Own, names: readonly string[]) {
  const { owner } = parent;
  for (const name of names) {
    const values = parent.all.has(name) ? parent.all : owner.all;
    if (!all.has(name) && values.has(name)) all.set(name, values.get(name));
    const shared = parent.outputs[name] ?? owner.outputs[name];
    if (shared && !Object.hasOwn(outputs, name)) outputs[name] = shared;
  }
}

/** Gives the scope its private copies, its own resources and its clients of `needed`. */
function enter(own: Own, needed: ReturnType<typeof closure>, plan: ScopedPlan) {
  const { parent, ready } = own;
  const { state } = parent;
  const { forks, deferred } = scopedResources(plan, needed.resources);
  const fresh = (name: string) => !ready.has(name);
  // With the dependencies, which the names that were asked for do not list.
  const resources = Object.keys(plan.resources).filter(fresh);
  inherit(own, resources);
  return enterResources(
    { ...own, state, resources: plan.resources },
    {
      forks: forks.filter(fresh),
      deferred: new Map([...deferred].filter(([name]) => fresh(name))),
      // Each is given once; a dependency that a test only now asks for is not `fresh`.
      clients: needed.resources,
    },
  ).pipe(Effect.tap(() => Effect.sync(() => resources.forEach((name) => ready.add(name)))));
}

/**
 * The first of what was asked for, or of what it depends on, that failed. A dependency that is up
 * only lost its client, and what depends on it still reaches it.
 */
function brokenIn(
  { failed, forked, outputs, parent }: Own,
  asked: readonly string[],
  dependencies: readonly string[],
) {
  const down = (name: string) => {
    const entry = parent.state.entries.get(name);
    const uncopied = entry?.kind === 'resource' && entry.isolate && !forked.has(name);
    return failed.has(name) && (uncopied || !Object.hasOwn(outputs, name));
  };
  return asked.find((name) => failed.has(name)) ?? dependencies.find(down);
}

/** Builds in the scope what `names` need and it does not have yet. */
function grow(own: Own, names: readonly string[]) {
  const { parent, kind, lifetime, all, ready, failed } = own;
  const { state } = parent;
  return Effect.gen(function* () {
    const needed = closure(state, names);
    const wanted = [...needed.resources, ...needed.values];
    const plan = scopedPlan(environment(state), needed.resources);
    const broken = brokenIn(own, wanted, Object.keys(plan.resources));
    if (broken !== undefined)
      return yield* Effect.fail(new SessionError({ cause: failed.get(broken) }));
    const fresh = wanted.filter((name) => !ready.has(name));
    inherit(own, fresh);
    yield* enter(own, needed, plan);
    for (const name of needed.values) {
      const entry = state.entries.get(name);
      if (!ready.has(name) && entry?.kind === 'value' && rank[entry.scope] === rank[kind]) {
        yield* build(name, entry, all, lifetime).pipe(
          Effect.tapError((error) => Effect.sync(() => failed.set(name, error.cause))),
        );
        ready.add(name);
      }
    }
    for (const name of fresh) ready.add(name);
    return undefined;
  });
}

/**
 * Lets a scope that is open ask for more. What lives longer is asked of the enclosing scopes, at the
 * same time for every caller; what is its own is built one request after the other.
 */
function extending(
  own: Own,
  { cancel, signal, self }: { cancel: AbortController; signal: AbortSignal; self: Self },
) {
  const { parent, lifetime } = own;
  let last: Promise<unknown> = Promise.resolve();
  const local = (names: readonly string[]) => {
    last = last.catch(noop).then(() => run(grow(own, names), signal));
    return last;
  };
  return (names: readonly string[]) => {
    const { open } = self;
    // Nothing can ask before the scope is handed over, nor after it ends.
    if (!open || open.ending)
      return Promise.reject(
        parent.owner.death() ??
          new TinfraError('scope_violation', 'Cannot use a binding after its test has finished'),
      );
    const program = attempt(() => parent.extend(names)).pipe(
      Effect.andThen(attempt(() => local(names))),
    );
    return holding<unknown>(open, lifetime, cancel)(runOpening(program, lifetime.errors, signal));
  };
}

/** Builds what a child has of its own for `names`, and hands over its scope. */
function building(own: Own, names: readonly string[], extend: Open['extend']) {
  const { parent, kind, lifetime, all, outputs } = own;
  const { state, owner } = parent;
  return Effect.gen(function* () {
    // Its owner opens what the session shares, also when a child is the first to ask.
    yield* attempt(() => owner.get(names));
    const plan = scopedPlan(environment(state), closure(state, names).resources);
    const parts = { kind, state, all, names, lifetime, parent, owner, plan, outputs, extend };
    const opening = grow(own, names).pipe(Effect.map(() => assemble(parts)));
    return yield* undoing(lifetime, opening);
  });
}

/** A suite or test scope inside `parent`: builds only the values of its own kind. */
export async function openChild(
  parent: Open,
  kind: 'suite' | 'test',
  names: readonly string[],
  // `deadline` is that of a cleanup already under way, which a failure here is part of.
  options: {
    readonly signal?: AbortSignal | undefined;
    readonly deadline?: Deadline;
    /** Aborts when the runner ends the test early. */
    readonly ends?: AbortSignal | undefined;
  } = {},
): Promise<Open> {
  checkChild(parent, kind, names);
  const cancel = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, cancel.signal]) : cancel.signal;
  const lifetime: Lifetime = {
    scope: Scope.makeUnsafe(),
    errors: [],
    deadline: options.deadline ?? cleanupDeadline(parent.state.cleanupTimeoutMs),
    cancelled: signal,
    ...(options.ends ? { ends: options.ends } : {}),
    lost: new AbortController(),
  };
  const hold = holding(parent, lifetime, cancel);
  const own: Own = {
    parent,
    kind,
    lifetime,
    all: new Map(),
    outputs: {},
    ready: new Set(),
    failed: new Map(),
    forked: new Set(),
    testClients: new Set(),
  };
  const self: Self = {};
  const extend = extending(own, { cancel, signal, self });
  const program = building(own, names, extend);
  return hold(
    runOpening(program, lifetime.errors, signal).then((open) => {
      self.open = open;
      if (!cancel.signal.aborted) return open;
      // The parent began closing as this one finished: what it did not take is released here.
      return closeFailed(cancel.signal.reason, async () => {
        if (!open.closing) await open.close(undefined, lifetime.deadline);
      });
    }),
  );
}
