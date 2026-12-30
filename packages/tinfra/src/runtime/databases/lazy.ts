import type * as Documents from './documents/conformance';
import type * as KeyValue from './keyvalue/conformance';
import type * as Relational from './relational/conformance';

// Types the deferred `require`, which `any` would otherwise hide.
declare function require(id: './documents/conformance'): typeof Documents;
declare function require(id: './keyvalue/conformance'): typeof KeyValue;
declare function require(id: './relational/conformance'): typeof Relational;

// A suite loads on its first call, so reading `conformance` evaluates none of them.

export const runDocumentDriverConformance: typeof Documents.runDocumentDriverConformance = (
  driver,
  options,
) => require('./documents/conformance').runDocumentDriverConformance(driver, options);

export const runKeyValueDriverConformance: typeof KeyValue.runKeyValueDriverConformance = (
  driver,
  options,
) => require('./keyvalue/conformance').runKeyValueDriverConformance(driver, options);

export const runRelationalDriverConformance: typeof Relational.runRelationalDriverConformance = (
  driver,
  options,
) => require('./relational/conformance').runRelationalDriverConformance(driver, options);
