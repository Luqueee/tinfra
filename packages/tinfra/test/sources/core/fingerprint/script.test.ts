import { expect, it } from 'vitest';
import { inspectScriptSource } from '../../../../src/sources/core/fingerprint';

it('lets a test import the project view, and no source depend on unhashed files', () => {
  const view = "import { project } from './.tinfra/project.mjs';";
  expect(() => inspectScriptSource('test/orders.test.ts', view)).not.toThrow();
  expect(() => inspectScriptSource('orders.spec.mjs', view)).not.toThrow();
  expect(() => inspectScriptSource('server.ts', view)).toThrow('Unsupported source input');
  expect(() => inspectScriptSource('server.ts', "import './orders.test';")).toThrow();
  expect(() => inspectScriptSource('server.ts', "require('../e2e/orders.spec.js')")).toThrow();
  expect(() => inspectScriptSource('server.ts', "import { test } from 'node:test';")).not.toThrow();
});
