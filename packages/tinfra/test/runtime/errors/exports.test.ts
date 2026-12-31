import { expect, it } from 'vitest';
import * as core from 'tinfra';
import * as adapters from 'tinfra/adapters';
import * as codegen from 'tinfra/codegen';
import * as engines from 'tinfra/engines';
import * as project from 'tinfra/project';
import * as protocols from 'tinfra/protocols';
import * as resources from 'tinfra/resources';
import manifest from '../../../package.json' with { type: 'json' };
import { classes } from './catalog';

const entries = { core, adapters, codegen, engines, project, protocols, resources };
const runners = ['./vitest', './node-test', './bun-test'];

const namesAnError = (name: string) => /Error$|^ConstraintViolation$|^Fragile$/.test(name);

it('gives every exported error class the family and a case in the catalog', () => {
  // A new entry of the package must be added above.
  expect(Object.keys(manifest.exports)).toHaveLength(Object.keys(entries).length + runners.length);
  const exported = new Map(
    Object.values(entries).flatMap((entry) =>
      Object.entries(entry).filter(([name]) => namesAnError(name)),
    ),
  );
  for (const [name, errorClass] of exported) {
    const inFamily =
      errorClass === core.TinfraError ||
      (typeof errorClass === 'function' && errorClass.prototype instanceof core.TinfraError);
    expect(inFamily, name).toBe(true);
  }
  expect([...exported.keys()].toSorted()).toEqual(classes.map(({ name }) => name).toSorted());
});
