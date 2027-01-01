export { client, scopeGrpcClient } from './create';
export { status } from './evidence';
export { codec, fromGrpcMetadata, serverTransport } from './transport';
export { StreamCallError, UnaryCallError } from './errors';
export type {
  ClientSecurity,
  DescServices,
  EndedBy,
  GrpcServiceClient,
  GrpcClient,
  BidiStream,
  BidiStreamMethod,
  ClientStream,
  ClientStreamMethod,
  GrpcClientOptions,
  Metadata,
  ServerStream,
  ServerStreamMethod,
  StreamOptions,
  StreamStatus,
  UnaryMethod,
  UnaryOptions,
  UnaryResult,
  UnaryStatus,
} from './model';
