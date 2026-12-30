import type { importers, SourceError, TinfraSources } from 'tinfra/codegen';
import type { sourceAdapters } from 'tinfra/adapters';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

export type GinExports = [typeof sourceAdapters.gin, SourceError];
export const ginSource: Same<Parameters<typeof importers.gin.load>[0], TinfraSources['gin']> = true;
