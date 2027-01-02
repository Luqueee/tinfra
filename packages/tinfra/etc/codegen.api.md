# Public API: tinfra/codegen

<!-- Changes require maintainer review. -->

## Exports

````text
export * as artifacts { check: checkArtifacts, plan: planArtifacts, write: writeArtifacts, writeNew: writeNewArtifacts };

export * as importers { express: expressSourceImporter, fastify: fastifySourceImporter, fiber: fiberSourceImporter, gin: ginSourceImporter };

export interface ArtifactInputs {
    readonly files: Readonly<Record<string, string>>;
    readonly generator: string;
    readonly dependencies: Readonly<Record<string, string>>;
    readonly sources: readonly {
        readonly id: string;
        readonly sha256: string;
    }[];
}

export declare function checkArtifacts(plan: ArtifactInputs, directory: string): Promise<readonly string[]>;

export declare function writeArtifacts(plan: ArtifactInputs, directory: string): Promise<void>;

/** Plans artifact paths without creating files; ownership validation is on by default. */
export declare function planArtifacts(plan: ArtifactInputs, directory: string, options?: {
    readonly validateOwnership?: boolean;
}): Promise<readonly string[]>;

/** Publishes a complete artifact set only when the destination does not exist. */
export declare function writeNewArtifacts(plan: ArtifactInputs, directory: string): Promise<void>;

export declare function generateClient(input: PortableHttpContract): Promise<ArtifactInputs>;

export declare function generateOpenApi(contract: PortableHttpContract, title: string): {
    readonly files: Readonly<Record<string, string>>;
};

/**
 * Generate the public contract module of a bound service: an ES module that exports `contract`,
 * ready for `http.client` and `http.bind`, and its declarations.
 *
 * @param name - Binding name used in the generated header and errors.
 * @param contract - Discovered portable HTTP contract.
 * @returns The text of `<name>.mjs` and of `<name>.d.mts`.
 * @throws If the contract cannot be represented by a generated client.
 * @example
 * ```ts
 * const { module, declarations } = await generateServiceContract('api', portableContract);
 * ```
 */
export declare function generateServiceContract(name: string, contract: PortableHttpContract): Promise<{
    readonly module: string;
    readonly declarations: string;
}>;

/** Load protobuf tooling only when RPC client generation is requested. */
export declare const generateClients: (...args: Parameters<typeof generateClientsImpl>) => Promise<import("../index.js").ArtifactInputs>;

/** Generate literal client bindings and retained evidence from a portable JSON contract. */
export declare function generateWebModel(source: {
    readonly id: string;
    readonly bytes: Uint8Array;
}): ArtifactInputs;

export declare class ContractAssemblyError extends TinfraError {
    readonly operation: string | undefined;
    readonly code: 'invalid_contract';
    readonly name = "ContractAssemblyError";
    constructor(message: string, operation: string | undefined);
}

/**
 * Joins the contracts of several documents into the contract of one service.
 *
 * Sources and schemas are identified by id (document-qualified), so the same document or schema
 * reached from two contracts counts once; a different content under the same id is an error. An
 * operation id used twice names both documents.
 *
 * @param contracts - Contracts to join, in order; at least one.
 * @returns A contract with every source, schema and operation.
 * @throws If `contracts` is empty, an id carries different content, or an operation id repeats.
 */
export declare function mergeContracts(contracts: readonly PortableHttpContract[]): PortableHttpContract;

export interface PortableHttpOperation {
    readonly id: string;
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly parameters: readonly PortableHttpParameter[];
    readonly responses: readonly PortableHttpResponse[];
    readonly requestBody?: {
        readonly required: boolean;
        readonly schema: string;
    };
    readonly source: string;
    readonly pointer: string;
}

export interface PortableHttpContract extends PortableContract<'http'> {
    readonly version: 1;
    readonly schemas: readonly PortableSchema[];
    readonly operations: readonly PortableHttpOperation[];
}

export interface PortableSchema {
    readonly id: string;
    readonly source: string;
    readonly pointer: string;
    readonly schema: JsonValue;
}

export interface PortableSource {
    readonly id: string;
    readonly sha256: string;
}

export interface PortableContract<TProtocol extends string = string> {
    readonly version: number;
    readonly protocol: TProtocol;
    readonly sources: readonly PortableSource[];
}

export interface PortableRpcMessage {
    readonly name: string;
    readonly file: string;
    readonly syntax: 'proto2' | 'proto3';
    readonly fields: readonly PortableRpcField[];
    readonly oneofs: readonly string[];
    readonly reservedNames: readonly string[];
    readonly reservedRanges: readonly {
        readonly start: number;
        readonly endExclusive: number;
    }[];
    readonly mapEntry: boolean;
}

export interface PortableRpcEnum {
    readonly name: string;
    readonly syntax: 'proto2' | 'proto3';
    readonly file: string;
    readonly allowAlias?: boolean;
    readonly reservedNames: readonly string[];
    readonly reservedRanges: readonly {
        readonly start: number;
        readonly endInclusive: number;
    }[];
    readonly values: readonly PortableRpcEnumValue[];
}

export interface PortableRpcMethod {
    readonly name: string;
    readonly file: string;
    readonly fullName: string;
    readonly input: string;
    readonly output: string;
    readonly kind: 'unary' | 'client-streaming' | 'server-streaming' | 'bidirectional-streaming';
}

export interface PortableRpcService {
    readonly name: string;
    readonly file: string;
    readonly methods: readonly PortableRpcMethod[];
}

export interface PortableRpcFile {
    readonly name: string;
    readonly package: string;
    readonly goPackage?: string;
    readonly syntax: 'proto2' | 'proto3';
    readonly dependencies: readonly string[];
    readonly publicDependencies: readonly number[];
    readonly weakDependencies: readonly number[];
    readonly optionDependencies: readonly string[];
}

export interface PortableRpcContract extends PortableContract<'grpc'> {
    readonly version: 1;
    readonly files: readonly PortableRpcFile[];
    readonly services: readonly PortableRpcService[];
    readonly messages: readonly PortableRpcMessage[];
    readonly enums: readonly PortableRpcEnum[];
}

export interface TinfraSources {
    readonly express: ExpressSourceOptions;
    readonly fastify: FastifySourceOptions;
    readonly fiber: FiberSourceOptions;
    readonly gin: GinSourceOptions;
    readonly openapi: OpenApiSourceOptions;
    readonly typespec: TypeSpecSourceOptions;
    readonly descriptor: {
        readonly path: string;
        readonly methods?: readonly string[];
    };
    readonly web: {
        readonly path?: string;
        readonly driver?: 'playwright' | 'puppeteer';
    };
}

export declare class DescriptorImportError extends TinfraError {
    readonly code: 'invalid_descriptor';
    readonly _tag = "DescriptorImportError";
    constructor(message: string, cause: unknown);
}

export interface DescriptorImportOptions {
    readonly roots: readonly string[];
    readonly methods?: readonly string[];
}

export declare function importDescriptorSet(path: string, options: DescriptorImportOptions): Promise<import("../../../../protocols/contracts/index.js").PortableRpcContract>;

export declare function importOpenApi(path: string, options: OpenApiImportOptions): Promise<import("../../../protocols/contracts/index.js").PortableHttpContract>;

export interface OpenApiImportOptions {
    readonly roots: readonly string[];
    /**
     * Parts of the document to drop instead of rejecting (see {@link OpenApiIgnorable}). Anything not
     * listed still fails with `unsupported field`.
     */
    readonly ignore?: readonly OpenApiIgnorable[];
    /** Raises the size of the slice the importer accepts; defaults are 20 operations and 128 schemas. */
    readonly limits?: {
        readonly operations?: number;
        readonly schemas?: number;
    };
}

/** Package managers supported by frontend start plans. */
export type FrontendManager = 'npm' | 'pnpm' | 'bun' | 'yarn';

/** A limitation or conflict discovered while inspecting or planning a frontend. */
export interface FrontendDiagnostic {
    readonly code: string;
    readonly message: string;
    readonly source?: string;
}

/** Inspection facts with their source; these do not select or execute anything. */
export interface FrontendEvidence {
    readonly managers: readonly {
        readonly name: FrontendManager;
        readonly source: string;
    }[];
    readonly scripts: readonly {
        readonly name: string;
        readonly source: string;
        readonly fixedPort?: number;
    }[];
    readonly diagnostics: readonly FrontendDiagnostic[];
}

/** Data for an explicitly authorized service start, not a running process. */
export interface StartPlan {
    /** Executable and arguments, without a shell command string. */
    readonly command: readonly string[];
    readonly cwd: string;
    /** Environment overrides passed to the selected script. */
    readonly env: Readonly<Record<string, string>>;
    readonly port: {
        readonly kind: 'fixed';
        readonly value: number;
    };
    readonly readiness: {
        readonly type: 'http' | 'tcp';
        readonly path?: string;
    };
    readonly diagnostics: readonly FrontendDiagnostic[];
}

/** A start plan or the diagnostics preventing a plan. */
export type StartPlanResult = {
    readonly ok: true;
    readonly plan: StartPlan;
} | {
    readonly ok: false;
    readonly diagnostics: readonly FrontendDiagnostic[];
};

export type WebDiscoveryLevel = 'N0' | 'N1';

export interface WebEvidence {
    /** Facts with the same kind and subject describe the same thing. */
    readonly kind: string;
    readonly subject: string;
    readonly value: WebEvidenceValue;
    readonly provenance: {
        readonly kind: 'static' | 'observed';
        readonly source: string;
    };
}

export interface WebDiscoveryDiagnostic {
    readonly code: string;
    readonly message: string;
    readonly source?: string;
}

export interface WebEvidenceConflict {
    readonly kind: string;
    readonly subject: string;
    readonly evidence: readonly WebEvidence[];
}

export interface WebDiscoveryResult {
    readonly level: WebDiscoveryLevel | undefined;
    readonly evidence: readonly WebEvidence[];
    readonly diagnostics: readonly WebDiscoveryDiagnostic[];
    readonly conflicts: readonly WebEvidenceConflict[];
    /** Matched N1 adapters only; undefined fingerprints disable caching for that adapter. */
    readonly fingerprints: readonly {
        readonly adapter: string;
        readonly fingerprint: string | undefined;
    }[];
}

/** Resolve explicitly supplied capabilities; it never caches or promotes facts to declarations. */
export declare function resolveWebDiscovery(adapters: readonly WebDiscoveryAdapter[], options: WebDiscoveryContext & {
    readonly levelCap: WebDiscoveryLevel;
}): Promise<WebDiscoveryResult>;

/** A framework source that could not be imported; `code` says why. */
export declare class SourceError extends TinfraError {
    readonly kind: 'express' | 'fastify' | 'fiber' | 'gin' | (string & Record<never, never>);
    readonly name = "SourceError";
    constructor(kind: 'express' | 'fastify' | 'fiber' | 'gin' | (string & Record<never, never>), code: string, message: string, options?: ErrorOptions);
}

export interface ImportDiagnostic {
    readonly code: string;
    readonly message: string;
    readonly source?: string;
    readonly pointer?: string;
}

export interface ImportResult<TContract> {
    readonly contract: TContract;
    readonly diagnostics: readonly ImportDiagnostic[];
}

export interface OperationSelection {
    readonly id: string;
    readonly path: string;
    readonly method?: DiscoveryMethod;
}

/** Where an Express service is read from; the single operation is the one to import. */
export interface ExpressSourceOptions {
    readonly root: string;
    readonly entry: string;
    readonly operation: OperationSelection;
}

export interface FastifySourceOptions {
    readonly root: string;
    readonly entry: string;
    readonly operations: readonly OperationSelection[];
}

/** What the Go analyzer needs; Fiber and Gin read the same shape. */
export interface GoSourceOptions {
    readonly root: string;
    readonly analyzer?: string;
    readonly operations: readonly OperationSelection[];
}

export declare const expressSourceImporter: ContractImporter<ExpressSourceOptions, Promise<ImportResult<PortableHttpContract>>>;

export declare const fastifySourceImporter: ContractImporter<FastifySourceOptions, Promise<ImportResult<PortableHttpContract>>>;

export declare const fiberSourceImporter: {
    id: string;
    version: string;
    sourceFormat: string;
    requiredCapabilities: string[];
    load: (options: import("../helper/index.js").GoSourceOptions) => Promise<{
        contract: PortableHttpContract;
        diagnostics: never[];
    }>;
};

export declare const ginSourceImporter: {
    id: string;
    version: string;
    sourceFormat: string;
    requiredCapabilities: string[];
    load: (options: import("../helper/index.js").GoSourceOptions) => Promise<{
        contract: PortableHttpContract;
        diagnostics: never[];
    }>;
};
````

## Referenced, not exported

```text
export declare function generateClients(contract: PortableRpcContract, descriptorBytes: Uint8Array): Promise<ArtifactInputs>;

export interface PortableHttpParameter {
    readonly name: string;
    readonly in: 'path' | 'query' | 'header';
    readonly required: boolean;
    readonly schema: string;
    readonly style?: 'form';
    readonly explode?: true;
}

export interface PortableHttpResponse {
    readonly status: number;
    readonly schema?: string;
}

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

export type RpcScalarType = 'double' | 'float' | 'int64' | 'uint64' | 'int32' | 'fixed64' | 'fixed32' | 'bool' | 'string' | 'bytes' | 'uint32' | 'sfixed32' | 'sfixed64' | 'sint32' | 'sint64';

export interface PortableRpcField {
    readonly name: string;
    readonly jsonName: string;
    readonly number: number;
    readonly type: {
        readonly kind: 'scalar';
        readonly scalar: RpcScalarType;
    } | {
        readonly kind: 'message' | 'enum';
        readonly name: string;
    };
    readonly cardinality: 'optional' | 'required' | 'repeated';
    readonly presence: 'implicit' | 'explicit';
    readonly proto3Optional: boolean;
    readonly oneof?: string;
    readonly packed?: boolean;
    readonly defaultValue?: string;
}

export interface PortableRpcEnumValue {
    readonly name: string;
    readonly number: number;
}

type Json = null | boolean | number | string | readonly Json[] | {
    readonly [key: string]: Json;
};

/** Why a check did not pass. */
export type CheckFinding = {
    readonly verdict: 'incomplete';
    readonly reason: string;
} | {
    readonly verdict: 'failed';
    readonly violations: readonly Readonly<Record<string, Json>>[];
};

/**
 * What may leave the process about one error: the data `TinfraError.diagnose` returns. There is no
 * message, cause or stack in it, of Tinfra or of anyone else.
 */
export type Diagnostic = {
    readonly version: 1;
    readonly context: Readonly<Record<string, string>>;
    readonly causes: readonly Diagnostic[];
    readonly cleanup: readonly Diagnostic[];
    readonly truncated: boolean;
    /** The names of what was known and left out. */
    readonly omitted: readonly string[];
} & ({
    readonly kind: 'tinfra';
    readonly code: string;
} | {
    readonly kind: 'check';
    readonly code: string;
    readonly report: CheckFinding;
} | {
    readonly kind: 'unknown';
    readonly name?: string;
    readonly code?: string;
});

/**
 * The base of every error that Tinfra exports, with a stable machine-readable code and an optional
 * original cause. Recognize one with `TinfraError.is`, or with `is` of its class.
 *
 * @remarks Codes of the environment include `resource_failed`, `dependency_cycle`, `timeout`,
 * `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `check_failed`, `check_incomplete`, `neither_order`, `operation_crashed` and
 * `unreachable_address`. Protocol,
 * database and import errors use `http_status`, `http_validation`, `http_parse`, `grpc_status`,
 * `constraint_violation`, `invalid_compose`, `invalid_contract` and `invalid_descriptor`;
 * `SourceError`, `ProjectError` and `ComponentError` have several each.
 */
export declare class TinfraError extends Error {
    readonly code: string;
    /**
     * Whether `value` is an error of this class, also one made by another installed copy of Tinfra.
     * A subclass of your own recognizes only its own errors. Never throws, whatever was thrown.
     * @param value - Anything, usually a caught value.
     */
    static is<T extends TinfraError>(this: {
        readonly prototype: T;
    }, value: unknown): value is T;
    /**
     * What may leave the process about a thrown value: versioned, bounded data with codes and no
     * message, cause or stack. Runs no code of the value and never throws.
     * @param value - Anything, usually a caught value.
     */
    static diagnose(value: unknown): Diagnostic;
    /**
     * Creates an error with its code, message and standard error options.
     * @param code - Stable snake_case identifier.
     * @param message - Human-readable explanation.
     * @param options - Standard error options, including the original cause.
     */
    constructor(code: string, message: string, options?: ErrorOptions);
}

/**
 * Parts of an OpenAPI document that describe more than the wire contract. The importer rejects them
 * by default; a caller that has decided they do not matter for its client lists them in `ignore`.
 *
 * - `extensions`: `x-*` fields, anywhere (names of properties, examples and enum values are kept).
 * - `security`: `security` requirements and `components.securitySchemes`. The client does not apply
 *   them: send the credentials as headers.
 * - `headers`: response `headers` and `components.headers`. Response headers are not typed.
 */
export type OpenApiIgnorable = 'extensions' | 'security' | 'headers';

/** JSON-compatible evidence, independent of any framework or browser. */
export type WebEvidenceValue = null | boolean | number | string | readonly WebEvidenceValue[] | {
    readonly [key: string]: WebEvidenceValue;
};

/** Bounded project access compatible with Kit's ProjectFiles value. */
export interface ProjectFilesPort {
    /** Listed project-relative paths using `/` separators. */
    readonly paths: readonly string[];
    /** Omitted or truncated paths, with the reason they were omitted. */
    skipped(): readonly string[];
    /** Text for a listed path only, or undefined when unavailable. */
    read(path: string): Promise<string | undefined>;
    /** Read one complete installed package manifest within the provider's bounds, or undefined. */
    readInstalledManifest?(packageName: string): Promise<string | undefined>;
}

/**
 * Optional bounded local-project access. When supplied, detectors must read only through this port.
 */
export interface WebDiscoveryContext {
    readonly cwd: string;
    readonly signal: AbortSignal;
    readonly files?: ProjectFilesPort;
}

export interface WebDiscoveryAdapter {
    /** Stable adapter identity, unique within a resolver call. */
    readonly id: string;
    readonly level: WebDiscoveryLevel;
    /** A non-match never invokes discovery or fingerprinting. */
    readonly detect: (context: WebDiscoveryContext) => Promise<{
        readonly matched: boolean;
        readonly diagnostics: readonly WebDiscoveryDiagnostic[];
    }>;
    readonly discover: (context: WebDiscoveryContext) => Promise<{
        readonly evidence: readonly WebEvidence[];
        readonly diagnostics: readonly WebDiscoveryDiagnostic[];
    }>;
    /** Complete N1 digest including detection inputs and adapter version; absent disables caching. */
    readonly fingerprint?: (context: WebDiscoveryContext) => Promise<string | undefined>;
}

export interface ContractImporter<TOptions, TResult> {
    readonly id: string;
    readonly version: string;
    readonly sourceFormat: string;
    readonly requiredCapabilities: readonly string[];
    readonly load: (options: TOptions) => TResult;
}

export declare const httpMethods: readonly ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export type DiscoveryMethod = (typeof httpMethods)[number];

export type FiberSourceOptions = GoSourceOptions;

export type GinSourceOptions = GoSourceOptions;

/**
 * The `source` of a binding whose contract is described by OpenAPI documents: `files` are
 * imported, one contract each, and joined into the contract of the binding.
 */
export interface OpenApiSourceOptions {
    /** The documents of the service, relative to the configuration directory; at least one. */
    readonly files: readonly string[];
    /** Directories the documents and their references may live in; defaults to the configuration directory. */
    readonly roots?: readonly string[];
    /** Parts of the documents to drop instead of rejecting; see `OpenApiIgnorable`. */
    readonly ignore?: readonly ('extensions' | 'security' | 'headers')[];
    /** Raises the slice limit of each document; defaults are 20 operations and 128 schemas. */
    readonly limits?: {
        readonly operations?: number;
        readonly schemas?: number;
    };
}

/**
 * The `source` of a binding whose contract is described by TypeSpec: `entry` is compiled and the
 * OpenAPI 3.1 document it describes is imported like an OpenAPI source.
 */
export interface TypeSpecSourceOptions extends Omit<OpenApiSourceOptions, 'files'> {
    /** The `.tsp` file of the service, relative to the configuration directory. */
    readonly entry: string;
}
```
