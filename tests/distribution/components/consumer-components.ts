import { components, defineComponent, loadComponents, localFiles } from 'tinfra';
import { cache, httpArtifacts, jsdelivr, npmRegistry } from 'tinfra';
import type {
  CacheCheck,
  CacheCleanup,
  CachedComponent,
  CacheEntry,
  CacheOptions,
  CachePruneOptions,
  CachePullOptions,
  CacheRemoveOptions,
  CacheSkipped,
  ComponentDescriptor,
  HttpArtifactsOptions,
  NpmRegistryOptions,
} from 'tinfra';
import type {
  cache as KitCache,
  httpArtifacts as KitHttpArtifacts,
  jsdelivr as KitJsdelivr,
  npmRegistry as KitNpmRegistry,
  CacheCheck as KitCacheCheck,
  CacheCleanup as KitCacheCleanup,
  CachedComponent as KitCachedComponent,
  CacheEntry as KitCacheEntry,
  CacheOptions as KitCacheOptions,
  CachePruneOptions as KitCachePruneOptions,
  CachePullOptions as KitCachePullOptions,
  CacheRemoveOptions as KitCacheRemoveOptions,
  CacheSkipped as KitCacheSkipped,
  ComponentDescriptor as KitComponentDescriptor,
  HttpArtifactsOptions as KitHttpArtifactsOptions,
  NpmRegistryOptions as KitNpmRegistryOptions,
} from '@tinfra/kit';
import { runComponentConformance, runComponentSourceConformance } from 'tinfra';
import type {
  ComponentError,
  BuiltComponent,
  Component,
  ComponentArtifact,
  ComponentConformanceCheck,
  ComponentConformanceOptions,
  ComponentDeclaration,
  ComponentErrorCode,
  ComponentEvent,
  ComponentFile,
  ComponentManifest,
  ComponentManifestFile,
  ComponentOptions,
  ComponentPackage,
  ComponentRuntime,
  ComponentSource,
  ComponentSourceConformanceOptions,
  ComponentSourceContext,
  LoadComponentsOptions,
  LockedComponent,
  PackedComponent,
} from 'tinfra';
import type {
  ComponentError as KitComponentError,
  components as KitComponents,
  defineComponent as KitDefineComponent,
  loadComponents as KitLoadComponents,
  localFiles as KitLocalFiles,
  runComponentConformance as KitRunComponentConformance,
  runComponentSourceConformance as KitRunComponentSourceConformance,
  BuiltComponent as KitBuiltComponent,
  Component as KitComponent,
  ComponentArtifact as KitComponentArtifact,
  ComponentConformanceCheck as KitComponentConformanceCheck,
  ComponentConformanceOptions as KitComponentConformanceOptions,
  ComponentDeclaration as KitComponentDeclaration,
  ComponentErrorCode as KitComponentErrorCode,
  ComponentEvent as KitComponentEvent,
  ComponentFile as KitComponentFile,
  ComponentManifest as KitComponentManifest,
  ComponentManifestFile as KitComponentManifestFile,
  ComponentOptions as KitComponentOptions,
  ComponentPackage as KitComponentPackage,
  ComponentRuntime as KitComponentRuntime,
  ComponentSource as KitComponentSource,
  ComponentSourceConformanceOptions as KitComponentSourceConformanceOptions,
  ComponentSourceContext as KitComponentSourceContext,
  LoadComponentsOptions as KitLoadComponentsOptions,
  LockedComponent as KitLockedComponent,
  PackedComponent as KitPackedComponent,
} from '@tinfra/kit';

export type ComponentExports = [
  typeof ComponentError,
  BuiltComponent,
  ComponentArtifact,
  ComponentConformanceOptions,
  ComponentDeclaration,
  ComponentErrorCode,
  ComponentEvent,
  ComponentFile,
  ComponentManifestFile,
  ComponentOptions,
  ComponentPackage,
  ComponentRuntime,
  ComponentSourceConformanceOptions,
  ComponentSourceContext,
  LoadComponentsOptions,
  LockedComponent,
];

export type KitComponentExports = [
  typeof KitComponentError,
  typeof KitComponents,
  typeof KitDefineComponent,
  typeof KitLoadComponents,
  typeof KitLocalFiles,
  typeof KitRunComponentConformance,
  typeof KitRunComponentSourceConformance,
  KitBuiltComponent,
  KitComponent,
  KitComponentArtifact,
  KitComponentConformanceCheck,
  KitComponentConformanceOptions,
  KitComponentDeclaration,
  KitComponentErrorCode,
  KitComponentEvent,
  KitComponentFile,
  KitComponentManifest,
  KitComponentManifestFile,
  KitComponentOptions,
  KitComponentPackage,
  KitComponentRuntime,
  KitComponentSource,
  KitComponentSourceConformanceOptions,
  KitComponentSourceContext,
  KitLoadComponentsOptions,
  KitLockedComponent,
  KitPackedComponent,
];

const source: ComponentSource = localFiles(new URL('file:///tmp/'));
const component: Component = defineComponent({
  id: 'external',
  source,
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
});

export async function author(): Promise<readonly PackedComponent[]> {
  const loaded: readonly Component[] = await loadComponents({ file: 'components.ts' });
  await components.lock({ components: [component, ...loaded] });
  await components.verify({ components: [component] });
  return components.pack({ components: [component] });
}

export const checks: readonly ComponentConformanceCheck[] = [
  ...runComponentSourceConformance(source, {
    artifact: { name: 'NOTICE' },
    bytes: new Uint8Array(),
    missing: { name: 'none' },
  }),
  ...runComponentConformance({ descriptor: 'external-1.0.0.json', runtimes: { node: 'node' } }),
];

export const identity = (manifest: ComponentManifest): string => manifest.identity;

export type CacheExports = [
  CacheCheck,
  CacheCleanup,
  CacheEntry,
  CacheOptions,
  CacheSkipped,
  ComponentDescriptor,
];

export type KitCacheExports = [
  typeof KitCache,
  typeof KitHttpArtifacts,
  typeof KitJsdelivr,
  typeof KitNpmRegistry,
  KitCacheCheck,
  KitCacheCleanup,
  KitCachedComponent,
  KitCacheEntry,
  KitCacheOptions,
  KitCachePruneOptions,
  KitCachePullOptions,
  KitCacheRemoveOptions,
  KitCacheSkipped,
  KitComponentDescriptor,
  KitHttpArtifactsOptions,
  KitNpmRegistryOptions,
];

const http: HttpArtifactsOptions = { headers: {}, redirects: [] };
const npm: NpmRegistryOptions = { integrity: {} };
export const sources: readonly ComponentSource[] = [
  httpArtifacts('https://artifacts.example', http),
  jsdelivr(),
  npmRegistry(npm),
];

export async function pull(options: CachePullOptions): Promise<readonly CachedComponent[]> {
  const remove: CacheRemoveOptions = { component: 'external@1.0.0' };
  const prune: CachePruneOptions = { olderThanDays: 30 };
  await cache.remove(remove);
  await cache.prune(prune);
  return cache.pull(options);
}

export const packedComponent = (manifest: ComponentDescriptor): Component =>
  defineComponent({ id: 'external', source, manifest });

// @ts-expect-error a component needs a source
defineComponent({ id: 'x', manifest: component.manifest });
