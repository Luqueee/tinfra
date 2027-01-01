import {
  ContractAssemblyError,
  DescriptorImportError,
  SourceError,
} from '../../../src/artifacts/codegen';
import { ComposeError } from '../../../src/infrastructure';
import { CycleError, Fragile, ResourceError, TinfraError } from '../../../src';
import { ComponentError, ProjectError } from '../../../src/project';
import {
  ConstraintViolation,
  GrpcStatusError,
  HttpResponseParseError,
  HttpStatusError,
  HttpValidationError,
  StreamCallError,
  UnaryCallError,
} from '../../../src/protocols';
import { createReport } from '../../../src/protocols/network/report';

const status = { code: 5, message: 'no such item' };
const unused = (): never => {
  throw new Error('unused');
};
const failed = { status, headers: {}, trailers: {}, error: new Error('rpc'), expectCode: unused };

/** One error of every class Tinfra exports, with the code it must carry. */
export const catalog = [
  [ResourceError, 'resource_failed', () => new ResourceError('db', 'acquire', 'no')],
  [CycleError, 'dependency_cycle', () => new CycleError(['a', 'b', 'a'])],
  [
    Fragile,
    'fragile',
    () => new Fragile(createReport([], { usedUp: false, durationMs: 0, seed: 1 })),
  ],
  [HttpStatusError, 'http_status', () => new HttpStatusError(new Response(null, { status: 409 }))],
  [HttpValidationError, 'http_validation', () => new HttpValidationError('response', [])],
  [HttpResponseParseError, 'http_parse', () => new HttpResponseParseError(new Response())],
  [UnaryCallError, 'grpc_status', () => new UnaryCallError(failed)],
  [StreamCallError, 'grpc_status', () => new StreamCallError(status)],
  [GrpcStatusError, 'grpc_status', () => new GrpcStatusError(5, 'no such item')],
  [
    ConstraintViolation,
    'constraint_violation',
    () => new ConstraintViolation('unique', 'items', 'id', 'driver'),
  ],
  [ComposeError, 'invalid_compose', () => new ComposeError([{ message: 'no' }])],
  [ContractAssemblyError, 'invalid_contract', () => new ContractAssemblyError('no', 'get')],
  [DescriptorImportError, 'invalid_descriptor', () => new DescriptorImportError('no', 'cause')],
  [SourceError, 'route_not_found', () => new SourceError('gin', 'route_not_found', 'No route')],
  [ProjectError, 'demo_exists', () => new ProjectError('demo_exists', 'no', 'hint')],
  [ComponentError, 'lock_drift', () => new ComponentError('lock_drift', 'no')],
] as const;

export const classes = [TinfraError, ...catalog.map(([errorClass]) => errorClass)];
