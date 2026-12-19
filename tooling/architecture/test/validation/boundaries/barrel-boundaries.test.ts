import { afterEach, expect, it } from 'bun:test';
import { cleanupFixtures, fixture } from './boundary-fixture';
import { validateArchitecture } from '../../../src/validation';

afterEach(cleanupFixtures);
it.each([
  ["import type { Schema as Local } from '@example/contracts';", false],
  ["export type { Schema as Local } from '@example/contracts';", false],
  ["type Local = import('@example/contracts').Schema;", false],
  ["import type { Http as Local } from '@example/contracts';", true],
  ["export type { Http as Local } from '@example/contracts';", true],
  ["import type { Missing } from '@example/contracts';", true],
  ["import { Group } from '@example/contracts';", true],
  ["import * as contracts from '@example/contracts';", true],
  ["const contracts = import('@example/contracts');", true],
  ["import '@example/contracts';", true],
])('checks actual owners through package barrels: %s', async (statement, denied) => {
  const registry = {
    version: 1,
    packages: [
      {
        name: '@tinfra/core',
        profile: 'foundation',
        path: 'packages/core',
        dependencies: ['@example/contracts'],
        entryPoints: ['packages/core/src/index.ts'],
        modules: ['feature'],
      },
      {
        name: '@example/contracts',
        profile: 'contracts',
        path: 'packages/contracts',
        dependencies: [],
        entryPoints: ['packages/contracts/src/index.ts'],
        modules: ['schema', 'http'],
      },
    ],
    modules: [
      {
        id: 'feature',
        package: '@tinfra/core',
        path: 'packages/core/src/feature',
        entryPoints: ['packages/core/src/feature/index.ts'],
        allowedModules: statement.includes('Missing') ? ['schema', 'http'] : ['schema'],
      },
      {
        id: 'schema',
        package: '@example/contracts',
        path: 'packages/contracts/src/schema',
        entryPoints: ['packages/contracts/src/schema/index.ts'],
        allowedModules: [],
      },
      {
        id: 'http',
        package: '@example/contracts',
        path: 'packages/contracts/src/http',
        entryPoints: ['packages/contracts/src/http/index.ts'],
        allowedModules: [],
      },
    ],
    externalDependencies: [],
  };
  const root = await fixture({
    'tooling/policies/registry.json': JSON.stringify(registry),
    'packages/core/src/feature/value.ts': `${statement}\nexport type Value = string;`,
    'packages/contracts/package.json': JSON.stringify({
      name: '@example/contracts',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
    'packages/contracts/README.md': '# Contracts',
    'packages/contracts/tsconfig.json': '{}',
    'packages/contracts/src/index.ts': [
      "export type { Internal as Schema } from './schema';",
      "export type { Http } from './http';",
      "export * as Group from './schema';",
    ].join('\n'),
    'packages/contracts/src/schema/index.ts': "export type { Schema as Internal } from './model';",
    'packages/contracts/src/schema/model.ts': 'export type Schema = string;',
    'packages/contracts/src/http/index.ts': "export type { Http } from './model';",
    'packages/contracts/src/http/model.ts': 'export type Http = string;',
  });
  const violations = (await validateArchitecture(root)).filter(
    (item) => item.ruleId === 'MODULE-001' && item.path === 'packages/core/src/feature/value.ts',
  );
  expect(violations.length > 0).toBe(denied);
});

it.each([
  ["import type { Schema } from '@example/facade';", ['schema'], false],
  ["import type { Schema } from '@example/facade';", ['local'], true],
  ["import * as facade from '@example/facade';", ['local'], true],
  ["const facade = import('@example/facade');", ['local'], true],
  ["import '@example/facade';", ['local'], true],
  ["import * as facade from '@example/facade';", ['local', 'schema'], false],
])('checks owners re-exported across package facades: %s', async (statement, allowed, denied) => {
  const registry = {
    version: 1,
    packages: [
      {
        name: '@tinfra/core',
        profile: 'foundation',
        path: 'packages/core',
        dependencies: ['@example/facade'],
        entryPoints: ['packages/core/src/index.ts'],
        modules: ['feature'],
      },
      {
        name: '@example/facade',
        profile: 'facade',
        path: 'packages/facade',
        dependencies: ['@example/contracts'],
        entryPoints: ['packages/facade/src/index.ts'],
        modules: ['local'],
      },
      {
        name: '@example/contracts',
        profile: 'contracts',
        path: 'packages/contracts',
        dependencies: [],
        entryPoints: ['packages/contracts/src/index.ts'],
        modules: ['schema'],
      },
    ],
    modules: [
      {
        id: 'feature',
        package: '@tinfra/core',
        path: 'packages/core/src/feature',
        entryPoints: ['packages/core/src/feature/index.ts'],
        allowedModules: allowed,
      },
      {
        id: 'local',
        package: '@example/facade',
        path: 'packages/facade/src/local',
        entryPoints: ['packages/facade/src/local/index.ts'],
        allowedModules: [],
      },
      {
        id: 'schema',
        package: '@example/contracts',
        path: 'packages/contracts/src/schema',
        entryPoints: ['packages/contracts/src/schema/index.ts'],
        allowedModules: [],
      },
    ],
    externalDependencies: [],
  };
  const root = await fixture({
    'tooling/policies/registry.json': JSON.stringify(registry),
    'packages/core/src/feature/value.ts': `${statement}\nexport type Value = string;`,
    'packages/facade/package.json': JSON.stringify({
      name: '@example/facade',
      dependencies: { '@example/contracts': 'workspace:*' },
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
    'packages/facade/README.md': '# Facade',
    'packages/facade/tsconfig.json': '{}',
    'packages/facade/src/index.ts': [
      "export type { Schema } from '@example/contracts';",
      "export type { Local } from './local';",
    ].join('\n'),
    'packages/facade/src/local/index.ts': "export type { Local } from './model';",
    'packages/facade/src/local/model.ts': 'export type Local = string;',
    'packages/contracts/package.json': JSON.stringify({
      name: '@example/contracts',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
    'packages/contracts/README.md': '# Contracts',
    'packages/contracts/tsconfig.json': '{}',
    'packages/contracts/src/index.ts': "export type { Schema } from './schema';",
    'packages/contracts/src/schema/index.ts': "export type { Schema } from './model';",
    'packages/contracts/src/schema/model.ts': 'export type Schema = string;',
  });
  const violations = (await validateArchitecture(root)).filter(
    (item) => item.ruleId === 'MODULE-001' && item.path === 'packages/core/src/feature/value.ts',
  );
  expect(violations.length > 0).toBe(denied);
});
