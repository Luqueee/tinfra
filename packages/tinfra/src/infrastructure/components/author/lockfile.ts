import { join } from 'node:path';
import { Effect, Schema } from 'effect';
import { componentError } from '../errors';
import { checkNetwork, fetchArtifact } from '../format/fetch';
import { atomicWrite, readRegular } from '../format/files';
import { compare } from '../format/identity';
import { attempt, fail } from '../format/run';
import { serialize, sha256, size } from '../format/schemas';
import type { LockedComponent } from '../model';
import type { Declared } from './declaration';
import type { Session } from './session';

const entry = Schema.Struct({
  declaration: sha256,
  inputs: Schema.Array(Schema.Struct({ from: Schema.String, size, sha256 })),
});

const decode = Schema.decodeUnknownSync(
  Schema.Struct({ version: Schema.Literal(1), components: Schema.Record(Schema.String, entry) }),
  { onExcessProperty: 'error' },
);

export type LockEntry = typeof entry.Type;
export type LockEntries = ReadonlyMap<string, LockEntry>;

const invalid = { code: 'lock_invalid', reason: 'Cannot read components.lock' } as const;

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** The entries of `components.lock`, or undefined when there is no lock. */
export function readLock(cwd: string) {
  return attempt(invalid, async (): Promise<LockEntries | undefined> => {
    try {
      const bytes = await readRegular(join(cwd, 'components.lock'), 64 * 1024 * 1024);
      if (!bytes) throw componentError('lock_invalid', 'components.lock is too large');
      const value: unknown = JSON.parse(bytes.toString('utf8'));
      return new Map(Object.entries(decode(value).components));
    } catch (error) {
      if (missing(error)) return undefined;
      throw error;
    }
  });
}

/** The lock entry of `component`, only when it was locked from this declaration. */
export function lockedEntry(lock: LockEntries | undefined, component: Declared) {
  const details = { component: component.id };
  const found = lock?.get(component.id);
  if (!found) return fail('lock_missing', 'The component is not locked', details);
  if (found.declaration !== component.digest)
    return fail('lock_drift', 'The declaration differs from components.lock', details);
  return Effect.succeed(found);
}

/** Fetches every input of one component, within the per-file and total limits. */
async function measure(session: Session, component: Declared): Promise<LockEntry> {
  checkNetwork(session.offline, component);
  const { fileBytes, totalBytes } = session.limits;
  const uses = new Map<string, number>();
  for (const { from } of component.files) uses.set(from, (uses.get(from) ?? 0) + 1);
  const inputs: LockEntry['inputs'][number][] = [];
  let total = 0;
  for (const [from, count] of [...uses].toSorted((a, b) => compare(a[0], b[0]))) {
    const bytes = Math.min(fileBytes, Math.floor((totalBytes - total) / count));
    const details = { component: component.id, file: from };
    const exceeded = () =>
      componentError('limit_exceeded', 'Input exceeds the size limits', details);
    const input = await fetchArtifact(session.context, {
      component,
      from,
      bound: { bytes, exceeded },
    });
    total += input.size * count;
    inputs.push({ from, ...input });
  }
  return { declaration: component.digest, inputs };
}

function summary(component: Declared, next: LockEntry, previous?: LockEntry): LockedComponent {
  return {
    id: component.id,
    version: component.version,
    changed: JSON.stringify(previous) !== JSON.stringify(next),
    inputs: next.inputs.length,
    bytes: next.inputs.reduce((sum, input) => sum + input.size, 0),
  };
}

function write(cwd: string, entries: LockEntries) {
  const sorted = [...entries].toSorted((a, b) => compare(a[0], b[0]));
  const content = serialize({ version: 1, components: Object.fromEntries(sorted) });
  return attempt({ code: 'lock_invalid', reason: 'Cannot write components.lock' }, () =>
    atomicWrite(join(cwd, 'components.lock'), content),
  );
}

/** Writes the lock only after every component was read; other entries are kept. */
export function lockComponents(session: Session, components: readonly Declared[]) {
  return Effect.gen(function* () {
    const entries = new Map(yield* readLock(session.cwd));
    const locked: LockedComponent[] = [];
    for (const component of components) {
      session.emit('reading', component.id);
      const next = yield* attempt(
        { code: 'input_failed', reason: 'Cannot read the inputs', component: component.id },
        () => measure(session, component),
      );
      locked.push(summary(component, next, entries.get(component.id)));
      entries.set(component.id, next);
    }
    yield* write(session.cwd, entries);
    for (const { id } of locked) session.emit('locked', id);
    return locked;
  });
}
