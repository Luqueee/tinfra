import type { Binding, Manifest, Problem } from '../manifest';
import { dependencyOrder } from './order';
import { outputsOf, refsOf } from './references';

function missing(binding: Binding, byName: ReadonlyMap<string, Binding>): Problem[] {
  return refsOf(binding).flatMap((item): Problem[] => {
    const target = byName.get(item.binding);
    if (target === undefined)
      return [
        {
          code: 'unknown-binding',
          message: `${binding.name}: refers to "${item.binding}", which is not declared`,
          hint: `Declare "${item.binding}" in the manifest or use a literal value`,
        },
      ];
    const outputs = outputsOf(target);
    if (outputs.includes(item.output)) return [];
    return [
      {
        code: 'unknown-output',
        message: `${binding.name}: "${item.binding}" has no output "${item.output}"`,
        hint: outputs.length
          ? `Its outputs are ${outputs.join(', ')}`
          : `It has no outputs: declare endpoints in "${item.binding}"`,
      },
    ];
  });
}

/** References between bindings and dependency cycles. */
export function graphProblems(manifest: Manifest): Problem[] {
  const byName = new Map(manifest.bindings.map((binding) => [binding.name, binding]));
  const ordering = dependencyOrder(manifest);
  return [
    ...manifest.bindings.flatMap((binding) => missing(binding, byName)),
    ...(ordering.ok
      ? []
      : [
          {
            code: 'cycle',
            message: `Bindings depend on each other: ${ordering.cycle.join(' -> ')}`,
            hint: 'Remove one of the references; a binding can only use what starts before it',
          },
        ]),
  ];
}
