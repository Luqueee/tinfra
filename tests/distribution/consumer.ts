import {
  createHttpClient,
  defineHttpContract as contractDefinition,
  defineHttpContract,
} from 'tinfra';
import type { HttpRawResult } from 'tinfra';
import { http } from 'tinfra/protocols';
import type {
  HttpClient,
  HttpClientOptions,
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
  GeneratedArtifacts,
  generateClient as codegenGenerate,
  GeneratedArtifacts as CodegenArtifacts,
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
  Equal<ReturnType<typeof generateServiceContract>, Promise<string>>
>;
export type OpenApiEmitter = Assert<
  Equal<ReturnType<typeof generateOpenApi>, { readonly files: Readonly<Record<string, string>> }>
>;
export type SourceShapes = Assert<
  Equal<Parameters<typeof importers.gin.load>[0], TinfraSources['gin']>
>;
export type DiscoveryErrors = Assert<
  Equal<SourceError['kind'], 'express' | 'fastify' | 'fiber' | 'gin'>
>;

export type CodegenPublicFunctions = [
  Assert<Equal<typeof codegenGenerate, typeof generateClient>>,
  Assert<Equal<CodegenArtifacts, GeneratedArtifacts>>,
];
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
const client = http.client({
  baseUrl: 'http://example.test/',
  contract: http.define({ user: { method: 'GET', path: '/:id', params, response } }),
});
const result = client.call('user', { id: '1' });
export type ResultIsExact = Assert<Equal<typeof result, Promise<{ name: string }>>>;
// @ts-expect-error input must match the declared schema
void client.call('user', { id: 1 });
// @ts-expect-error unknown operations are not callable
void client.call('missing', { id: '1' });
// @ts-expect-error required parameters cannot be omitted
void client.call('user');
export type FacadeContractMatchesOwner = Assert<Equal<HttpContract, ContractHttpContract>>;
export type ClientMatchesFactory = Assert<Equal<typeof client, HttpClient<typeof clientContract>>>;
const clientContract = contractDefinition({
  user: { method: 'GET', path: '/:id', params, response },
});
const options: HttpClientOptions<typeof clientContract> = {
  baseUrl: 'http://example.test/',
  contract: clientContract,
};
const request: HttpRequestOptions = { signal: new AbortController().signal };
const directClient = createHttpClient(options);
void directClient.call('user', { id: '1' }, request);
void defineHttpContract(clientContract);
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
  | HttpOperationResult<typeof clientContract.user>
  | HttpRawResult;
export type CompilerFunctions = typeof generateClient | typeof importOpenApi;
export type CompilerTypes = GeneratedArtifacts | OpenApiImportOptions;
