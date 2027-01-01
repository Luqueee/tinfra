import { http } from 'tinfra/protocols';
import type { Network } from 'tinfra/resources';
import type {
  HttpClient,
  Assertable,
  HttpClientOptions,
  ArmedFault,
  Fault,
  FaultArming,
  FaultReport,
  Injection,
  FaultRequest,
  HttpExchange,
  HttpFault,
  HttpFaults,
  HttpFaultSeen,
  HttpOperationHandle,
  HttpRawClient,
  HttpOperationResult,
  HttpRequestOptions,
  HttpContract as ContractHttpContract,
  HttpInput,
  HttpMethod,
  HttpOperation,
  JsonValue,
  HttpContract,
  HttpResponseParseError,
  HttpStatusError,
  HttpValidationError,
} from 'tinfra/protocols';
import type {
  importOpenApi,
  OpenApiImportOptions,
  generateClient,
  generateClient as codegenGenerate,
  generateOpenApi,
  generateServiceContract,
  ImportDiagnostic,
  ImportResult,
  OperationSelection,
  ContractAssemblyError,
  importers,
  SourceError,
  TinfraSources,
  PortableContract,
  PortableHttpContract,
  PortableHttpOperation,
  PortableSchema,
} from 'tinfra/codegen';
import type {
  contracts,
  ContractImporter,
  SourceAdapter,
  SourceAdapterDefinition,
  SourceContext,
  defineSourceAdapter,
  digests,
  DiscoveredOperation,
  sourceAdapters,
} from 'tinfra/adapters';
import type { StandardSchemaV1 } from '@standard-schema/spec';

type Equal<TActual, TExpected> = 0 extends 1 & TActual
  ? false
  : [TActual] extends [TExpected]
    ? [TExpected] extends [TActual]
      ? true
      : false
    : false;
type Assert<TValue extends true> = TValue;

declare module 'tinfra/codegen' {
  interface TinfraSources {
    readonly custom: { readonly endpoint: string };
  }
}

export type CustomSource = Assert<Equal<TinfraSources['custom'], { readonly endpoint: string }>>;

export type DiscoveryHelpers = [
  [typeof contracts.parseRoute],
  [
    OperationSelection,
    typeof contracts.validateSelections,
    typeof digests.sha256,
    typeof digests.tree,
  ],
  [typeof contracts.assembleHttp, ContractAssemblyError],
  [DiscoveredOperation, typeof contracts.validateHttp],
];
export type SourceAdapterExports = [
  TinfraSources,
  SourceAdapter<PortableHttpContract>,
  SourceAdapterDefinition<unknown, PortableHttpContract>,
  SourceContext,
  typeof defineSourceAdapter,
  typeof sourceAdapters.fiber,
  typeof sourceAdapters.express,
  typeof sourceAdapters.fastify,
];
export type ServiceContract = Assert<
  Equal<
    Awaited<ReturnType<typeof generateServiceContract>>,
    { readonly module: string; readonly declarations: string }
  >
>;
export type OpenApiEmitter = Assert<
  Equal<ReturnType<typeof generateOpenApi>, { readonly files: Readonly<Record<string, string>> }>
>;
export type SourceShapes = Assert<
  Equal<Parameters<typeof importers.gin.load>[0], TinfraSources['gin']>
>;
export type DiscoveryErrors = Assert<Equal<SourceError['kind'], string>>;

export type CodegenPublicFunctions = [Assert<Equal<typeof codegenGenerate, typeof generateClient>>];
export type DiscoveryResult = Assert<
  Equal<ImportResult<PortableHttpContract>['diagnostics'], readonly ImportDiagnostic[]>
>;
export type DiscoveryOptions = Assert<
  Equal<
    Parameters<ContractImporter<string, Promise<ImportResult<PortableHttpContract>>>['load']>[0],
    string
  >
>;
export type SchemaEntrypoint = [
  Parameters<typeof contracts.bundleSchemas>[0],
  Assert<
    Equal<
      ReturnType<typeof contracts.jsonSchemaCodec.bundleSchemas>,
      ReturnType<typeof contracts.bundleSchemas>
    >
  >,
];

const params: StandardSchemaV1<{ id: string }> = {
  '~standard': { version: 1, vendor: 'consumer', validate: () => ({ value: { id: '1' } }) },
};
const response: StandardSchemaV1<unknown, { name: string }> = {
  '~standard': { version: 1, vendor: 'consumer', validate: () => ({ value: { name: 'Ada' } }) },
};
const clientContract = http.define({
  user: { method: 'GET', path: '/{id}', input: { path: params }, responses: { 200: response } },
});
const options: HttpClientOptions = { baseUrl: 'http://example.test/' };
const client = http.client({ ...options, contract: clientContract });
const request: HttpRequestOptions = { signal: new AbortController().signal };
const result = client.user.call({ path: { id: '1' } }, request);
export type ResultIsExact = Assert<Equal<typeof result, Promise<{ name: string }>>>;
export type HandleIsNamed = Assert<
  Equal<typeof client.user, HttpOperationHandle<(typeof clientContract)['user']>>
>;
export type ExchangeIsNamed = Assert<
  Equal<ReturnType<typeof client.user.exchange>, Promise<HttpExchange>>
>;
export type ResultIsAssertable = Assert<
  Awaited<ReturnType<typeof client.user.result>> extends Assertable<{ status: 200 }> ? true : false
>;
export const rawClient: HttpRawClient = http.transport(client);
// @ts-expect-error input must match the declared schema
void client.user.call({ path: { id: 1 } });
// @ts-expect-error unknown operations do not exist
void client.missing.call();
// @ts-expect-error required input cannot be omitted
void client.user.call();
export type FacadeContractMatchesOwner = Assert<Equal<HttpContract, ContractHttpContract>>;
export type ClientMatchesFactory = Assert<Equal<typeof client, HttpClient<typeof clientContract>>>;
export type StatusResponse = Assert<Equal<HttpStatusError['response'], Response>>;
export type ParseResponse = Assert<Equal<HttpResponseParseError['response'], Response>>;
export type ValidationPhase = Assert<Equal<HttpValidationError['phase'], 'request' | 'response'>>;
export type SupportedHttpMethod = HttpMethod;
export type PortableExports =
  | HttpInput
  | HttpOperation
  | JsonValue
  | PortableContract
  | PortableHttpContract
  | PortableHttpOperation
  | PortableSchema
  | HttpOperationResult<typeof clientContract.user>;
export type CompilerFunctions = typeof generateClient | typeof importOpenApi;
export type CompilerTypes = OpenApiImportOptions;
declare const net: Network<'billing'>;
export const faults: HttpFaults<'billing'> = http.faults(net, {
  when: (call: FaultRequest) => call.headers['idempotency-key'] === 'k-1',
});
// Inferred on purpose: its declaration names every type of a fault.
export const lostReply = faults.loseReply({ method: 'POST', path: '/charges' }).once();
export type FaultIsNamed = Assert<Equal<typeof lostReply, HttpFault>>;
export type FaultSaw = Assert<Equal<HttpFaultSeen['service'], string>>;
// @ts-expect-error the network has no such service
faults.unreachable({ service: 'other' });
export type FaultIsArmed = Assert<
  Equal<HttpFault['arm'], (arming: FaultArming) => Promise<ArmedFault<HttpFaultSeen>>>
>;
export type FaultReports = Assert<
  Equal<ReturnType<ArmedFault<HttpFaultSeen>['report']>, FaultReport<HttpFaultSeen>>
>;
export type FaultInjects = Assert<
  Equal<FaultReport<HttpFaultSeen>['injections'], readonly Injection<HttpFaultSeen>[]>
>;
export type FaultFinds = Assert<
  Equal<FaultReport<HttpFaultSeen>['found'], readonly Fault<HttpFaultSeen>[] | undefined>
>;
