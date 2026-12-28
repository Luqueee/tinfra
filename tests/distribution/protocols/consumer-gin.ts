import type { ginSourceAdapter, ginSourceImporter, GinSourceError, GinSourceOptions } from 'tinfra';
import type { TinfraSources } from 'tinfra';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

export type GinExports = [typeof ginSourceAdapter, GinSourceError];
export const ginOptions: Same<Parameters<typeof ginSourceImporter.load>[0], GinSourceOptions> =
  true;
export const ginSource: Same<TinfraSources['gin'], GinSourceOptions> = true;
