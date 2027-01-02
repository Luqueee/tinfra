import { Effect } from 'effect';
import { TinfraError } from '../../../../runtime/errors';
import { exhausted } from '../../budget';
import type { Entry } from '../campaign';
import { smallChanges } from './changes';
import { changed } from './healthy';
import type { Plays, Vary } from './types';

export function checked({ count, seed }: Vary): Vary {
  if (Number.isSafeInteger(count) && count >= 0 && Number.isSafeInteger(seed)) {
    return { count, seed };
  }
  const message = `\`vary\` takes a whole \`count\` from 0 and a whole \`seed\`, not ${count} and ${seed}.`;
  throw new TinfraError('scenario_failed', message);
}

/** The value that a change wrote, without repeating a text that may be a secret. */
function shown(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === '') return "''";
  return Array.isArray(value) ? `${value.length} items` : `another ${typeof value}`;
}

interface Progress {
  readonly count: number;
  readonly refused: boolean;
}

interface Varied {
  readonly name: string;
  readonly input: unknown;
  readonly control: Entry;
}

/** The last scenario of the budget is for running the case again, after a refusal. */
function onlyTheRerunFits({ ledger }: Plays): boolean {
  const { maxScenarios } = ledger.allowance;
  if (ledger.started < maxScenarios.value - 1) return false;
  ledger.reasons.add(exhausted('maxScenarios', maxScenarios));
  return true;
}

const enough = (plays: Plays, made: number, { count, refused }: Progress) =>
  made === count || (refused && onlyTheRerunFits(plays));

/** `entry`, keeping what it discovers to run after it, each of which `skip` may leave out. */
function followed(entry: Entry, skip: () => boolean) {
  const after: Entry[] = [];
  const watched: Entry = {
    ...entry,
    body: (scene) =>
      Effect.map(entry.body(scene), (found) => {
        after.push(...found.map((one) => ({ ...one, skip })));
        return after;
      }),
  };
  return { watched, after };
}

/** One change at a time. Every entry has run when the next one is asked for. */
function* changesOf(plays: Plays, { count, seed }: Vary, { name, input, control }: Varied) {
  if (control.result !== 'passed' || count === 0) return;
  const broken = new Set<string>();
  let made = 0;
  let refused = false;
  for (const { field, to, data } of smallChanges(input, seed, broken)) {
    if (enough(plays, made, { count, refused })) break;
    made += 1;
    const label = `${name}: change ${made} (${field || 'input'}: ${shown(to)})`;
    const change = changed(plays, { name: label, input: data });
    // What follows a change leaves the slot of the rerun too, once a rerun is due.
    const { watched, after } = followed(change, () => refused && onlyTheRerunFits(plays));
    yield watched;
    if ([watched, ...after].some(({ result }) => result === 'failed')) broken.add(field);
    refused ||= watched.result === 'refused';
  }
  if (made === 0) plays.ledger.reasons.add(`${name}: there is nothing to vary in its input`);
  if (refused) yield changed(plays, { name: `${name}: original again`, input, original: true });
}

export function* variations(plays: Plays, vary: Vary, cases: readonly Varied[]): Generator<Entry> {
  for (const one of cases) yield* changesOf(plays, vary, one);
}
