import type * as Suite from './suite';

// Types the deferred `require`, which `any` would otherwise hide.
declare function require(id: './suite'): typeof Suite;

// A suite loads on its first call, so reading `conformance` evaluates none of them.

export const runComponentResourceConformance: typeof Suite.runComponentResourceConformance = (
  options,
) => require('./suite').runComponentResourceConformance(options);
