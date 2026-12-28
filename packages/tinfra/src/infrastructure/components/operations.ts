import type { BuiltComponent, ComponentOptions, LockedComponent, PackedComponent } from './model';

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
