import type { Diagnostic } from './diagnostic';
import { field, isOpaque, members, tagsOf } from './read';
import { finding } from './report';
import type { Notes } from './report';

const maxDepth = 5;
const maxNodes = 32;
const maxMembers = 5;
const plainCode = /^[\w.:-]{1,64}$/;
const plainName = /^[A-Za-z_$][\w$]{0,63}$/;

interface Walk {
  readonly seen: Set<unknown>;
  nodes: number;
}

/** A short plain identifier of `value`, or a note that it was left out. */
function plain(value: unknown, key: string, pattern: RegExp, notes: Notes): string | undefined {
  const found = field(value, key);
  if (found === undefined) return undefined;
  if (typeof found === 'string' && pattern.test(found)) return found;
  notes.omitted.add(key);
  return undefined;
}

function contextOf(value: unknown, notes: Notes): Record<string, string> {
  const context: Record<string, string> = {};
  for (const key of ['id', 'phase', 'status']) {
    const found = field(value, key);
    if (found === undefined) continue;
    if (typeof found === 'number' || (typeof found === 'string' && plainCode.test(found)))
      context[key] = String(found);
    else notes.omitted.add(`context.${key}`);
  }
  return context;
}

const isRelease = (value: unknown) =>
  tagsOf(value).includes('tinfra/ResourceError') && field(value, 'phase') === 'release';

/** What hangs below `value`: its causes, and apart from them what could not be released. */
function below(value: unknown, tinfra: boolean, notes: Notes) {
  const listed = members(field(value, 'errors'), maxMembers);
  const left = members(tinfra ? field(value, 'cleanup') : undefined, maxMembers);
  if (listed.cut || left.cut) notes.truncated = true;
  const cause = field(value, 'cause');
  // The first of a list is the primary failure, also when it is a release.
  const released = listed.items.slice(1).filter(isRelease);
  const causes = [...(cause === undefined ? [] : [cause]), ...listed.items];
  return {
    causes: causes.filter((item) => !released.includes(item)),
    cleanup: [...left.items, ...released],
  };
}

function children(values: readonly unknown[], walk: Walk, depth: number, notes: Notes) {
  return values.flatMap((value) => {
    if (walk.seen.has(value)) return [];
    if (depth >= maxDepth || walk.nodes >= maxNodes) {
      notes.truncated = true;
      return [];
    }
    return [project(value, walk, depth + 1)];
  });
}

/** What kind of failure `value` is, from the class that Tinfra gave it. */
function kindOf(value: unknown, tags: readonly unknown[], notes: Notes) {
  const code = plain(value, 'code', plainCode, notes);
  if (tags.length > 0 && code !== undefined) {
    const report = tags.includes('tinfra/CheckError')
      ? finding(field(value, 'report'), notes)
      : undefined;
    return report
      ? ({ kind: 'check', code, report } as const)
      : ({ kind: 'tinfra', code } as const);
  }
  const name = plain(value, 'name', plainName, notes);
  return {
    kind: 'unknown' as const,
    ...(name === undefined ? {} : { name }),
    ...(code === undefined ? {} : { code }),
  };
}

function project(value: unknown, walk: Walk, depth: number): Diagnostic {
  walk.nodes += 1;
  const notes: Notes = { omitted: new Set(), truncated: false };
  const known = isOpaque(value);
  if (known) walk.seen.add(value);
  else notes.omitted.add('value');
  const tags = tagsOf(value);
  if (field(value, 'message') !== undefined) notes.omitted.add('message').add('stack');
  const kind = kindOf(value, tags, notes);
  const context = tags.length > 0 ? contextOf(value, notes) : {};
  const links = below(value, tags.length > 0, notes);
  const causes = children(links.causes, walk, depth, notes);
  const cleanup = children(links.cleanup, walk, depth, notes);
  return {
    version: 1,
    ...kind,
    context,
    causes,
    cleanup,
    truncated: notes.truncated,
    omitted: [...notes.omitted],
  };
}

/** The projection of a thrown value that may leave the process; see `TinfraError.diagnose`. */
export const diagnose = (value: unknown): Diagnostic =>
  project(value, { seen: new Set(), nodes: 0 }, 0);
