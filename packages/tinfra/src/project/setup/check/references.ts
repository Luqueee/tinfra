import type { Binding, Ref, Value } from '../manifest';

const databaseOutputs = ['host', 'port', 'address', 'url'];

/** The engines Tinfra has a resource for. */
export const supportedEngines = ['postgres', 'redis'];

function valuesOf(binding: Binding): Iterable<Value> {
  if (binding.kind === 'database') return [];
  return Object.values(binding.env ?? {});
}

/** The references a binding makes to other bindings, in its `env`. */
export function refsOf(binding: Binding): Ref[] {
  return [...valuesOf(binding)].filter(
    (value): value is Ref => typeof value === 'object' && value.kind === 'ref',
  );
}

/** The outputs a binding offers to the ones that depend on it. */
export function outputsOf(binding: Binding): string[] {
  if (binding.kind === 'service') return ['url'];
  if (binding.kind === 'database') return databaseOutputs;
  return [
    ...new Set([...Object.keys(binding.endpoints ?? {}), ...Object.keys(binding.expose ?? {})]),
  ];
}

/** The names a binding depends on, sorted and without repeats. */
export function dependenciesOf(binding: Binding): string[] {
  return [...new Set(refsOf(binding).map((item) => item.binding))].toSorted();
}
