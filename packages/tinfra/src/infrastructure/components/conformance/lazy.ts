import type * as Packed from './packed';
import type * as Source from './source';

// Types the deferred `require`, which `any` would otherwise hide.
declare function require(id: './packed'): typeof Packed;
declare function require(id: './source'): typeof Source;

// A suite loads on its first call, so reading `conformance` evaluates none of them.

export const runComponentConformance: typeof Packed.runComponentConformance = (options) =>
  require('./packed').runComponentConformance(options);

export const runComponentSourceConformance: typeof Source.runComponentSourceConformance = (
  source,
  options,
) => require('./source').runComponentSourceConformance(source, options);
