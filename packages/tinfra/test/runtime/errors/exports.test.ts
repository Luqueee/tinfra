import { expect, it } from 'vitest';
import * as core from 'tinfra';
import * as adapters from 'tinfra/adapters';
import * as codegen from 'tinfra/codegen';
import * as engines from 'tinfra/engines';
import * as project from 'tinfra/project';
import * as protocols from 'tinfra/protocols';
import * as resources from 'tinfra/resources';
import { classes } from './catalog';

const entries = [core, adapters, codegen, engines, project, protocols, resources];

const isErrorClass = (value: unknown): value is abstract new (...args: never[]) => Error =>
  typeof value === 'function' && value.prototype instanceof Error;

it('gives every exported error class the family and a case in the catalog', () => {
  const exported = new Map(
    entries.flatMap((entry) =>
      Object.entries(entry).flatMap(([name, value]: [string, unknown]) =>
        isErrorClass(value) ? [[name, value] as const] : [],
      ),
    ),
  );
  for (const [name, errorClass] of exported) {
    const inFamily =
      errorClass === core.TinfraError || errorClass.prototype instanceof core.TinfraError;
    expect(inFamily, name).toBe(true);
  }
  expect([...exported.keys()].toSorted()).toEqual(classes.map(({ name }) => name).toSorted());
});
