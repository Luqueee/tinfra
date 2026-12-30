import type { Template, template } from 'tinfra';
import type {
  JobOptions,
  MongoOptions,
  ServiceDefaults,
  ServiceLogs,
  job,
  logs,
  mongo,
  port,
  serviceWith,
} from 'tinfra/resources';
import type {
  CallContext,
  Document,
  DocumentClient,
  DocumentFilter,
  DocumentSchemas,
  GrpcServeOptions,
  GrpcServer,
  GrpcStatusError,
  Handler,
  HttpCredentials,
  ServerWriter,
} from 'tinfra/protocols';
import type { mergeContracts } from 'tinfra/codegen';
import type {
  DocumentConnection,
  DocumentDriver,
  DocumentSource,
  drivers,
  conformance,
} from 'tinfra/adapters';

export type SandboxTypes = [
  CallContext,
  Document,
  DocumentClient,
  DocumentConnection,
  DocumentDriver,
  DocumentFilter,
  DocumentSchemas,
  DocumentSource,
  GrpcServeOptions,
  GrpcServer,
  Handler,
  HttpCredentials,
  JobOptions,
  MongoOptions,
  ServerWriter<unknown>,
  ServiceDefaults,
  ServiceLogs,
  Template,
];
export type SandboxValues = [
  typeof drivers.documentClient,
  typeof drivers.documentSource,
  typeof job,
  typeof logs,
  typeof mergeContracts,
  typeof mongo,
  typeof drivers.mongo,
  typeof port,
  typeof conformance.document,
  typeof serviceWith,
  typeof template,
  GrpcStatusError,
];
