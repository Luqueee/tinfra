import type {
  BuiltComponent,
  CacheCheck,
  CacheCleanup,
  CachedComponent,
  CacheEntry,
  CacheOptions,
  CachePruneOptions,
  CachePullOptions,
  CacheRemoveOptions,
  ComponentOptions,
  LockedComponent,
  PackedComponent,
} from './model';

/** Local authoring operations. The implementation loads on first use. */
export const components = {
  async lock(options: ComponentOptions): Promise<readonly LockedComponent[]> {
    return (await import('./author')).lock(options);
  },
  async build(options: ComponentOptions): Promise<readonly BuiltComponent[]> {
    return (await import('./author')).build(options);
  },
  async verify(options: ComponentOptions): Promise<readonly BuiltComponent[]> {
    return (await import('./author')).verify(options);
  },
  async pack(options: ComponentOptions): Promise<readonly PackedComponent[]> {
    return (await import('./author')).pack(options);
  },
};

/** The store shared by the projects of one user. The implementation loads on first use. */
export const cache = {
  async pull(options: CachePullOptions): Promise<readonly CachedComponent[]> {
    return (await import('./cache')).pull(options);
  },
  async list(options?: CacheOptions): Promise<readonly CacheEntry[]> {
    return (await import('./cache')).list(options);
  },
  async verify(options?: CacheOptions): Promise<readonly CacheCheck[]> {
    return (await import('./cache')).verify(options);
  },
  async remove(options: CacheRemoveOptions): Promise<CacheCleanup> {
    return (await import('./cache')).remove(options);
  },
  async prune(options: CachePruneOptions): Promise<CacheCleanup> {
    return (await import('./cache')).prune(options);
  },
};
