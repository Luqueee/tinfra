import { TinfraError } from '../../../resources';
import type { Environment } from '../../../resources';
import type { State } from './entries';

// Registered symbol: a config file may load its own copy of tinfra, and its root must still answer.
const selection = Symbol.for('tinfra.selectedResources');

export type Selection = (names?: readonly string[]) => Environment;

const isSelection = (value: unknown): value is Selection => typeof value === 'function';

/** Lets `selectedResources` ask `project`, whose state only its own copy of tinfra can read. */
export function answerSelection(project: object, answer: Selection): void {
  Reflect.defineProperty(project, selection, { value: answer });
}

/**
 * The resources `names` need, with what they depend on; all of them without `names`. Starts nothing.
 *
 * @param project - A Tinfra root.
 */
export function selectedResources(project: object, names?: readonly string[]): Environment {
  const answer: unknown = Reflect.get(project, selection);
  if (!isSelection(answer)) throw new TypeError('Not a Tinfra project');
  return answer(names);
}

export interface Closure {
  /** Resources to acquire; the runtime adds whatever they reference. */
  readonly resources: readonly string[];
  /** Values to build, in declaration order. */
  readonly values: readonly string[];
}

/** The bindings that `names` need: the names themselves and, for values, the bindings in `needs`. */
export function closure(state: State, names: readonly string[]): Closure {
  const resources = new Set<string>();
  const values = new Set<string>();
  const visit = (name: string): void => {
    const entry = state.entries.get(name);
    if (!entry) throw new TinfraError('unknown_binding', `Unknown binding "${name}"`);
    if (entry.kind === 'resource') resources.add(name);
    else if (!values.has(name)) {
      entry.needs.forEach(visit);
      values.add(name);
    }
  };
  names.forEach(visit);
  return {
    resources: [...resources],
    values: [...state.entries.keys()].filter((name) => values.has(name)),
  };
}
