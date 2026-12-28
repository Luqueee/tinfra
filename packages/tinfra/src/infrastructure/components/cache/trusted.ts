import { Effect } from 'effect';
import { declare } from '../author/declaration';
import type { Declared } from '../author/declaration';
import { lockedEntry, readLock } from '../author/lockfile';
import type { LockEntry, LockEntries } from '../author/lockfile';
import { expectedManifest } from '../author/verify';
import { componentError } from '../errors';
import type { Limits } from '../format/paths';
import { attempt } from '../format/run';
import { parseDescriptor, serialize } from '../format/schemas';
import type { PackedDescriptor } from '../format/schemas';
import type { Component, ComponentDescriptor, ComponentManifest, ComponentSource } from '../model';

interface Common {
  readonly id: string;
  readonly source: ComponentSource;
  /** What the installed files must match. */
  readonly manifest: ComponentManifest;
}

/** A component with the manifest its consumer trusts, and how to obtain its files. */
export type Trusted = Common &
  (
    | { readonly kind: 'inputs'; readonly declared: Declared; readonly locked: LockEntry }
    | { readonly kind: 'archive'; readonly descriptor: PackedDescriptor }
  );

function packed(component: Component, value: ComponentDescriptor, limits: Limits): Trusted {
  const { id, source } = component;
  const descriptor = parseDescriptor(serialize(value), limits);
  if (descriptor.manifest.id !== id)
    throw componentError('declaration-invalid', 'The id differs from the descriptor', {
      component: id,
    });
  return { id, source, manifest: descriptor.manifest, kind: 'archive', descriptor };
}

function declaredComponent(component: Component, lock: LockEntries | undefined, limits: Limits) {
  return Effect.gen(function* () {
    const declared = yield* invalid(component, () => declare(component));
    const locked = yield* lockedEntry(lock, declared);
    const manifest = yield* invalid(component, () => expectedManifest(declared, locked, limits));
    const { id, source } = declared;
    return { id, source, manifest, kind: 'inputs', declared, locked } satisfies Trusted;
  });
}

function invalid<A>(component: Component, work: () => A) {
  return attempt(
    {
      code: 'declaration-invalid',
      reason: 'Invalid component declaration',
      component: component.id,
    },
    work,
  );
}

/** Resolves every component before anything is fetched; the lock is read once, when needed. */
export function trustAll(components: readonly Component[], cwd: string, limits: Limits) {
  return Effect.gen(function* () {
    const locks = yield* Effect.cached(readLock(cwd));
    return yield* Effect.forEach(components, (component) => {
      const { manifest } = component;
      if ('archive' in manifest)
        return invalid(component, () => packed(component, manifest, limits));
      return Effect.flatMap(locks, (lock) => declaredComponent(component, lock, limits));
    });
  });
}
