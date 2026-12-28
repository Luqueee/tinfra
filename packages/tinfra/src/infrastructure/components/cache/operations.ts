import { resolve } from 'node:path';
import { Effect } from 'effect';
import { isOffline } from '../format/fetch';
import { limits as defaults } from '../format/paths';
import type { Limits } from '../format/paths';
import { attempt, interruptible } from '../format/run';
import type { ComponentError } from '../errors';
import type {
  CacheCheck,
  CacheCleanup,
  CachedComponent,
  CacheEntry,
  CacheOptions,
  CachePruneOptions,
  CachePullOptions,
  CacheRemoveOptions,
  ComponentSourceContext,
} from '../model';
import { listEntries, pruneEntries, removeEntry, verifyEntries } from './inventory';
import type { Store } from './inventory';
import type { Wait } from './lock';
import { acquire } from './resolve';
import type { Resolution } from './resolve';
import { storeRoot } from './store';
import { trustAll } from './trusted';

export interface Tuning {
  readonly wait: Wait;
  readonly limits: Limits;
}

/** Internal: tests shrink the bounds. */
export const tuning: Tuning = {
  wait: { waitMillis: 15 * 60 * 1000, pollMillis: 100 },
  limits: defaults,
};

const signalOf = (options: { readonly signal?: AbortSignal | undefined }) =>
  options.signal ?? new AbortController().signal;

const root = attempt({ code: 'store-unavailable', reason: 'Cannot locate the store' }, () =>
  storeRoot(),
);

/**
 * The resolutions of one operation, in declaration order. Each is an input of the scoped
 * `acquire`. All share one source context: sources memoize on it.
 */
export function open(options: CachePullOptions, bounds: Tuning = tuning) {
  const signal = signalOf(options);
  const cwd = resolve(options.cwd ?? '.');
  const fetches = new AbortController();
  const context: ComponentSourceContext = { cwd, signal: fetches.signal };
  return Effect.gen(function* () {
    const shared = {
      root: yield* root,
      context,
      limits: bounds.limits,
      wait: bounds.wait,
      offline: isOffline(options.offline),
      abandon: () => fetches.abort(signal.reason),
    };
    const trusted = yield* trustAll(options.components, cwd, bounds.limits);
    return trusted.map((component): Resolution => {
      const { id } = component;
      const emit: Resolution['emit'] = (type, extra = {}) => {
        // A cancelled caller hears nothing more, even while others keep the work alive.
        if (!signal.aborted) options.onEvent?.({ type, id, ...extra });
      };
      return { ...shared, trusted: component, emit };
    });
  });
}

function pullOne(resolution: Resolution) {
  return Effect.gen(function* () {
    const { directory, manifest, cached } = yield* acquire(resolution);
    if (cached) resolution.emit('cached');
    return {
      id: resolution.trusted.id,
      version: manifest.componentVersion,
      identity: manifest.identity,
      directory,
      files: manifest.files.length,
      bytes: manifest.files.reduce((sum, file) => sum + file.size, 0),
      cached,
    } satisfies CachedComponent;
  }).pipe(Effect.scoped);
}

export function pull(
  options: CachePullOptions,
  bounds: Tuning = tuning,
): Promise<readonly CachedComponent[]> {
  const program = Effect.flatMap(open(options, bounds), (all) => Effect.forEach(all, pullOne));
  return interruptible(program, signalOf(options));
}

/** Runs a store-wide operation; nothing is resolved or fetched. */
function onStore<A>(
  options: CacheOptions,
  bounds: Tuning,
  work: (store: Store) => Effect.Effect<A, ComponentError>,
): Promise<A> {
  const program = Effect.flatMap(root, (path) => work({ root: path, ...bounds }));
  return interruptible(program, signalOf(options));
}

export function list(
  options: CacheOptions = {},
  bounds: Tuning = tuning,
): Promise<readonly CacheEntry[]> {
  return onStore(options, bounds, listEntries);
}

export function verify(
  options: CacheOptions = {},
  bounds: Tuning = tuning,
): Promise<readonly CacheCheck[]> {
  return onStore(options, bounds, verifyEntries);
}

export function remove(
  options: CacheRemoveOptions,
  bounds: Tuning = tuning,
): Promise<CacheCleanup> {
  return onStore(options, bounds, (store) => removeEntry(store, options.component));
}

export function prune(options: CachePruneOptions, bounds: Tuning = tuning): Promise<CacheCleanup> {
  return onStore(options, bounds, (store) => pruneEntries(store, options.olderThanDays));
}
