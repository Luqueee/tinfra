// What a source adapter needs to build a portable contract.
export { bundleSchemas } from '../../artifacts';
export {
  assembleHttpContract as assembleHttp,
  validateHttpOperations as validateHttp,
} from '../../protocols/contracts/assembly';
export { jsonSchemaCodec } from '../../protocols/contracts/json-schema';
export { decodeWebContract as decodeWeb } from '../../protocols/contracts/web';
export { parseRoutePattern as parseRoute, validateSelections } from '../../sources/core';
