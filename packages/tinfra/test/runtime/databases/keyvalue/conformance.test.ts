import { it } from 'vitest';
import { conformance } from '../../../../src/runtime';
import { memoryKeyValueDriver } from './memory-driver';

for (const check of conformance.keyValue(memoryKeyValueDriver().driver, {
  outputs: {},
  prefix: 'tinfra:conf:',
}))
  it(`the in-memory driver ${check.name}`, () => check.run());

for (const check of conformance.keyValue(memoryKeyValueDriver(undefined, false).driver, {
  outputs: {},
  prefix: 'tinfra:conf:',
  databases: false,
}))
  it(`the in-memory driver without numbered databases ${check.name}`, () => check.run());
