import type * as Suite from './conformance';

// Types the deferred `require`, which `any` would otherwise hide.
declare function require(id: './conformance'): typeof Suite;

// The suite loads on its first call, so reading `conformance` does not evaluate it.
export const runWebDriverConformance: typeof Suite.runWebDriverConformance = (driver, options) =>
  require('./conformance').runWebDriverConformance(driver, options);
