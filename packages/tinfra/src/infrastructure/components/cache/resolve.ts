import { Effect, Fiber } from 'effect';
import type { Scope } from 'effect';
import { componentError } from '../errors';
import type { ComponentError } from '../errors';
import { checkNetwork } from '../format/fetch';
import { attempt, fail } from '../format/run';
import type { ComponentManifest } from '../model';
import { install } from './install';
import type { Installation } from './install';
import { lockFile } from './lock';
import type { Wait } from './lock';
import { checkEntry, entryPath, lockPath, statusOf, touch } from './store';

/** What one operation resolves a component with. */
export interface Resolution extends Installation {
  readonly offline: boolean;
  readonly wait: Wait;
  /** Aborts `context.signal`: nobody is waiting for this operation's fetches anymore. */
  readonly abandon: () => void;
}

export interface Acquired {
  /** Read-only; holds the component's files while the scope is open. */
  readonly directory: string;
  readonly manifest: ComponentManifest;
  /** False when this call installed it. */
  readonly cached: boolean;
}

const rounds = 4;

const unreadable = (component: string) =>
  ({ code: 'file_mismatch', reason: 'Cannot check the stored entry', component }) as const;

const check = ({ root, trusted }: Resolution) =>
  attempt(unreadable(trusted.id), () =>
    checkEntry(entryPath(root, trusted.manifest.identity), trusted.manifest),
  );

const present = ({ root, trusted }: Resolution) =>
  Effect.promise(() => statusOf(entryPath(root, trusted.manifest.identity))).pipe(
    Effect.map((status) => status !== undefined),
  );

function waiting(resolution: Resolution) {
  return {
    wait: resolution.wait,
    component: resolution.trusted.id,
    onBusy: () => resolution.emit('waiting'),
  };
}

/** Installs under the exclusive lock; false when another writer published the entry. */
function write(resolution: Resolution) {
  const { root, trusted } = resolution;
  return Effect.gen(function* () {
    // An entry that appears while waiting is complete: publication is one rename.
    const skip = (yield* present(resolution)) ? undefined : present(resolution);
    const lock = yield* lockFile(lockPath(root, trusted.manifest.identity), 'exclusive', {
      ...waiting(resolution),
      ...(skip === undefined ? {} : { skip }),
    });
    if (lock === undefined) return false;
    if (lock === 'unavailable')
      return yield* fail('store_unavailable', 'Cannot lock the store entry', {
        component: trusted.id,
      });
    if (yield* check(resolution).pipe(Effect.orElseSucceed(() => false))) return false;
    yield* install(resolution);
    return true;
  }).pipe(Effect.scoped);
}

interface Flight {
  readonly fiber: Fiber.Fiber<boolean, ComponentError>;
  readonly abandon: () => void;
  waiters: number;
}

/** One install per store and identity in this process. */
const flights = new Map<string, Flight>();

const flightKey = ({ root, trusted }: Resolution) => `${root}\0${trusted.manifest.identity}`;

function board(key: string, resolution: Resolution) {
  const current = flights.get(key);
  if (current) {
    current.waiters++;
    resolution.emit('waiting');
    return { flight: current, leader: false };
  }
  const fiber = Effect.runFork(write(resolution));
  const flight: Flight = { fiber, abandon: resolution.abandon, waiters: 1 };
  flights.set(key, flight);
  // Failures are not retained.
  fiber.addObserver(() => {
    if (flights.get(key) === flight) flights.delete(key);
  });
  return { flight, leader: true };
}

/** A waiter leaves without disturbing the others; the last one to leave stops the work. */
function leave(key: string, flight: Flight) {
  return Effect.suspend(() => {
    if (--flight.waiters > 0 || flight.fiber.pollUnsafe() !== undefined) return Effect.void;
    if (flights.get(key) === flight) flights.delete(key);
    flight.abandon();
    return Fiber.interrupt(flight.fiber);
  });
}

/** True when the shared install was started by this caller and it installed the entry. */
function shared(resolution: Resolution) {
  const key = flightKey(resolution);
  return Effect.acquireUseRelease(
    Effect.sync(() => board(key, resolution)),
    ({ flight, leader }) =>
      Effect.map(Fiber.join(flight.fiber), (installed) => leader && installed),
    ({ flight }) => leave(key, flight),
  );
}

/** Why a miss cannot be repaired by fetching, if it cannot. */
function checkRepair(resolution: Resolution, broken: ComponentError | undefined) {
  const { offline, trusted } = resolution;
  return attempt(unreadable(trusted.id), () => {
    if (offline && trusted.source.local !== true && broken) throw broken;
    checkNetwork(offline, trusted, trusted.manifest.identity);
  });
}

/** One look at the entry under a shared lock, which stays held only on a hit. */
function look(resolution: Resolution) {
  const path = lockPath(resolution.root, resolution.trusted.manifest.identity);
  return Effect.gen(function* () {
    const lock = yield* lockFile(path, 'shared', waiting(resolution));
    const state = yield* check(resolution).pipe(
      Effect.map((hit) => ({ hit, broken: undefined })),
      Effect.catch((broken) => Effect.succeed({ hit: false, broken })),
    );
    if (state.hit) {
      yield* Effect.promise(() => touch(path));
      return { ...state, readOnly: false };
    }
    if (typeof lock === 'object') lock.release();
    return { ...state, readOnly: lock === 'unavailable' };
  });
}

/**
 * The verified entry of a component, installed when needed. The shared lock is held until the
 * scope closes, so the entry cannot be replaced or removed meanwhile.
 */
export function acquire(
  resolution: Resolution,
): Effect.Effect<Acquired, ComponentError, Scope.Scope> {
  const { root, trusted } = resolution;
  const { manifest, id } = trusted;
  return Effect.gen(function* () {
    let installed = false;
    for (let round = 0; round < rounds; round++) {
      // Joining comes before the lock: a waiter on the lock would not keep the work alive.
      if (!resolution.offline && flights.has(flightKey(resolution))) yield* shared(resolution);
      const state = yield* look(resolution);
      if (state.hit)
        return { directory: entryPath(root, manifest.identity), manifest, cached: !installed };
      yield* checkRepair(resolution, state.broken);
      if (state.readOnly)
        return yield* fail('store_unavailable', 'The store is not writable', { component: id });
      installed = (yield* shared(resolution)) || installed;
    }
    return yield* Effect.fail(
      componentError('store_busy', 'The entry keeps changing', { component: id }),
    );
  });
}
