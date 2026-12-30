import { defineComponent, componentSources, conformance } from 'tinfra/adapters';
import type {
  Component,
  ComponentDeclaration,
  ComponentRuntime,
  ComponentSource,
  ComponentSourceContext,
} from 'tinfra/adapters';
import { components, cache } from 'tinfra/project';
import type {
  CacheCleanup,
  CacheEntry,
  CacheOptions,
  ComponentError,
  ComponentErrorCode,
  ComponentEvent,
  ComponentManifest,
  ComponentOptions,
  ComponentPackage,
  LoadComponentsOptions,
} from 'tinfra/project';
import type {
  cache as KitCache,
  components as KitComponents,
  CacheCleanup as KitCacheCleanup,
  CacheEntry as KitCacheEntry,
  CacheOptions as KitCacheOptions,
  ComponentError as KitComponentError,
  ComponentErrorCode as KitComponentErrorCode,
  ComponentEvent as KitComponentEvent,
  ComponentManifest as KitComponentManifest,
  ComponentOptions as KitComponentOptions,
  ComponentPackage as KitComponentPackage,
  LoadComponentsOptions as KitLoadComponentsOptions,
} from '@tinfra/kit';

export type ComponentExports = [
  typeof ComponentError,
  ComponentDeclaration,
  ComponentErrorCode,
  ComponentEvent,
  ComponentOptions,
  ComponentPackage,
  ComponentRuntime,
  ComponentSourceContext,
  LoadComponentsOptions,
];

export type KitComponentExports = [
  typeof KitComponentError,
  typeof KitComponents,
  KitComponentErrorCode,
  KitComponentEvent,
  KitComponentManifest,
  KitComponentOptions,
  KitComponentPackage,
  KitLoadComponentsOptions,
];

const source: ComponentSource = componentSources.local(new URL('file:///tmp/'));
const component: Component = defineComponent({
  id: 'external',
  source,
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
});

export async function author() {
  const loaded: readonly Component[] = await components.load({ file: 'components.ts' });
  await components.lock({ components: [component, ...loaded] });
  await components.verify({ components: [component] });
  return components.pack({ components: [component] });
}

export const checks = [
  ...conformance.componentSource(source, {
    artifact: { name: 'NOTICE' },
    bytes: new Uint8Array(),
    missing: { name: 'none' },
  }),
  ...conformance.component({ descriptor: 'external-1.0.0.json', runtimes: { node: 'node' } }),
];

export const identity = (manifest: ComponentManifest): string => manifest.identity;

export type CacheExports = [CacheCleanup, CacheEntry, CacheOptions];

export type KitCacheExports = [typeof KitCache, KitCacheCleanup, KitCacheEntry, KitCacheOptions];

export const sources: readonly ComponentSource[] = [
  componentSources.http('https://artifacts.example', { headers: {}, redirects: [] }),
  componentSources.jsdelivr(),
  componentSources.npm({ integrity: {} }),
];

export async function pull(options: Parameters<typeof cache.pull>[0]) {
  await cache.remove({ component: 'external@1.0.0' });
  await cache.prune({ olderThanDays: 30 });
  return cache.pull(options);
}

// @ts-expect-error a component needs a source
defineComponent({ id: 'x', manifest: component.manifest });
