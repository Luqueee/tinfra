import { describe, expect, it } from 'bun:test';
import { decodeInventory, inventoryErrors } from '../../src/api/gates/inventory';
import type { Surface } from '../../src/api/gates/surface';

const inventory = (finishedPhases: number[]) =>
  decodeInventory({
    finishedPhases,
    entries: {
      tinfra: { values: ['ref', 'open'], types: ['Ref'] },
      'tinfra/codegen': { values: ['artifacts'], groups: { artifacts: { plan: 'planArtifacts' } } },
    },
    phases: { 'tinfra:open': 2 },
    pending: { tinfra: { atOnce: 7 } },
    renamed: {},
    hidden: { tinfra: ['Values'] },
    private: ['listKeys'],
    withdrawn: { atOnce: 'check.concurrency', writeGenerated: 'artifacts.write' },
  });

/** A surface from names: `values` in ESM and declarations, `types` only in declarations. */
function surface(
  name: string,
  values: readonly (string | [string, string[]])[],
  types: readonly string[] = [],
): Surface {
  const exported = new Map(
    values.map((value) => {
      const [key, members] = typeof value === 'string' ? [value, []] : value;
      return [key, new Set(members)];
    }),
  );
  return { name, esm: exported, values: exported, types: new Set(types) };
}

const today = surface(
  'tinfra',
  ['ref', 'planArtifacts', 'atOnce', 'writeGenerated', 'listKeys'],
  ['Ref', 'Values'],
);
const root = surface('tinfra', ['ref', 'atOnce'], ['Ref']);
const codegen = surface('tinfra/codegen', [['artifacts', ['plan']]]);

describe('before the entries move', () => {
  it('accepts every name where it is today', () => {
    expect(inventoryErrors(inventory([]), [today])).toEqual([]);
  });

  it('rejects a name the inventory does not know, and a pending name that disappeared', () => {
    expect(inventoryErrors(inventory([]), [surface('tinfra', ['ref', 'surprise'])])).toEqual([
      'tinfra: `surprise` is not in tooling/policies/public-inventory.json: add it there and to public-inventory.md, or remove the export',
      'tinfra: `atOnce` is pending until phase 7 but is not exported: restore it, or remove it from `pending`',
    ]);
  });
});

describe('once phase 1 is finished', () => {
  it('accepts the target entries with the pending name still in the root', () => {
    expect(inventoryErrors(inventory([1]), [root, codegen])).toEqual([]);
  });

  it('names every export left behind', () => {
    expect(inventoryErrors(inventory([1]), [today, codegen])).toEqual([
      'tinfra: `planArtifacts` is `artifacts.plan` of tinfra/codegen: move it into the group and remove the export',
      'tinfra: `writeGenerated` is withdrawn; use artifacts.write: remove the export',
      'tinfra: `listKeys` is private: remove the export',
      'tinfra: `Values` only appears in signatures: remove the export',
    ]);
  });

  it('rejects a group member exported flat and missing from its group', () => {
    const flat = surface('tinfra/codegen', [['artifacts', []], 'planArtifacts']);
    expect(inventoryErrors(inventory([1]), [root, flat])).toEqual([
      'tinfra/codegen: `planArtifacts` is `artifacts.plan` of tinfra/codegen: move it into the group and remove the export',
      'tinfra/codegen: `artifacts.plan` is missing: the group `artifacts` must have this member in ESM and declarations',
    ]);
  });

  it('checks each name by kind and reports a missing entry', () => {
    const swapped = surface('tinfra', ['Ref', 'atOnce'], ['ref']);
    expect(inventoryErrors(inventory([1]), [swapped])).toEqual([
      'tinfra: `ref` must be a value, present in ESM and declarations: export it from here',
      'tinfra: `Ref` must be a type only, but it is exported as a value',
      'tinfra/codegen: the package has no such entry: add it to `exports` with artifacts',
    ]);
  });
});

it('requires a later name only when its phase is finished', () => {
  expect(inventoryErrors(inventory([1, 2]), [root, codegen])).toEqual([
    'tinfra: `open` must be a value, present in ESM and declarations: export it from here',
  ]);
});
