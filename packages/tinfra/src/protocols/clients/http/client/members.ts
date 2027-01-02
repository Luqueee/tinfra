// The members of `http`: declarations of functions, so a `declaration: true` consumer can name them.
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ValidateFunction } from 'ajv/dist/2020.js';
import type { HttpContract } from '../../../contracts/http';
import { generatedContract } from '../../generated';
import type { GeneratedContext } from '../../generated';
import { createOperationClient, scopeOperationClient } from './operation';
import type { HttpClient, HttpCredentials } from './types';

export { defineOperations as define, mergeOperations as merge } from '../../../contracts/http';
export { createOperationClient as client, operationTransport as transport } from './operation';
export { httpFaults as faults } from '../../../network';

const schemaRef = (name: string) => `urn:tinfra:contract#/$defs/${name}`;

/** Ajv loads on the first validation, so that importing `tinfra` does not evaluate it. */
async function compiler(definitions: Readonly<Record<string, unknown>>) {
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  ajv.addSchema({ $id: 'urn:tinfra:contract', $defs: definitions });
  return ajv;
}

/**
 * Standard Schema validators over the JSON Schema 2020-12 `definitions` of a contract. The modules
 * that `tinfra generate` writes use it, so a project needs no validator of its own.
 */
export function jsonSchemas(definitions: Readonly<Record<string, unknown>>) {
  let loaded: ReturnType<typeof compiler> | undefined;
  type Ajv = Awaited<ReturnType<typeof compiler>>;
  const standard = (compile: (ajv: Ajv) => ValidateFunction): StandardSchemaV1 => {
    let check: ValidateFunction | undefined;
    const validate = async (value: unknown) => {
      check ??= compile(await (loaded ??= compiler(definitions)));
      if (check(value)) return { value };
      return {
        issues: (check.errors ?? []).map((issue) => ({
          message: `${issue.instancePath} ${issue.message ?? 'invalid'}`,
        })),
      };
    };
    return { '~standard': { version: 1, vendor: 'tinfra', validate } };
  };
  return {
    /** The validator of one definition. */
    schema: (name: string) =>
      standard((ajv) => {
        const found = ajv.getSchema(schemaRef(name));
        if (!found) throw new Error(`Unknown schema definition: ${name}`);
        return found;
      }),
    /** The validator of an object of parameters, each one with its definition. */
    parameters: (
      properties: readonly (readonly [name: string, definition: string])[],
      required: readonly string[],
    ) =>
      standard((ajv) =>
        ajv.compile({
          type: 'object',
          additionalProperties: false,
          properties: Object.fromEntries(
            properties.map(([name, definition]) => [name, { $ref: schemaRef(definition) }]),
          ),
          required,
        }),
      ),
  };
}

interface ManagedOptions<TEndpoint extends string> {
  readonly endpoint?: TEndpoint;
  readonly credentials?: HttpCredentials;
}

function managed<TEndpoint extends string>(options: ManagedOptions<TEndpoint>) {
  const { endpoint: name, credentials } = options;
  const connect = <const TContract extends HttpContract>(
    outputs: Readonly<Record<string, string>>,
    contract: TContract,
  ): HttpClient<TContract> => {
    const baseUrl = outputs[name ?? 'url'];
    if (baseUrl === undefined)
      throw new TypeError(`The HTTP client needs the output "${name ?? 'url'}"`);
    return createOperationClient({ baseUrl, contract, ...(credentials ? { credentials } : {}) });
  };
  // `NoInfer`: only the options name the endpoint, never the type that `bind` expects.
  const endpoint: { readonly protocol: 'http'; readonly name?: NoInfer<TEndpoint> } = {
    protocol: 'http',
    ...(name === undefined ? {} : { name }),
  };
  return { connect, endpoint };
}

/** The view a test gets: the same connections, with calls that end with the test. */
function viewOfClient<TClient extends object>(
  client: TClient,
  { signal }: { readonly signal: AbortSignal },
) {
  return scopeOperationClient(client, signal);
}

/** The same for a generated client, which the configuration knows only as `unknown`. */
function viewOfGenerated(client: unknown, context: { readonly signal: AbortSignal }): unknown {
  return viewOfClient(Object(client), context);
}

/** On a factory: the operations of its contract, by which `allow.faults` names them. */
const OPERATIONS = Symbol.for('tinfra.operations');

const routesOf = (contract: HttpContract) =>
  Object.entries(contract).map(([name, { method, path }]) => ({ name, method, path }));

/**
 * A managed client of `contract` on an `http` endpoint of the bound resource, `url` unless
 * `endpoint` names another one.
 */
export function bind<const TContract extends HttpContract, const TEndpoint extends string = never>(
  contract: TContract,
  options: ManagedOptions<TEndpoint> = {},
) {
  const { connect, endpoint } = managed(options);
  const create = async (
    outputs: Readonly<Record<string, string>>,
  ): Promise<HttpClient<TContract>> => connect(outputs, contract);
  const factory = Object.assign(create, { endpoint, scoped: viewOfClient<HttpClient<TContract>> });
  // Not a member of the factory: only `allow.faults` reads it.
  return Object.defineProperty(factory, OPERATIONS, { value: routesOf(contract) });
}

const isContract = (value: unknown): value is HttpContract =>
  typeof value === 'object' && value !== null;

/** Read only for `allow.faults`: otherwise the client alone loads the contract. */
const generatedOperations = async (context: GeneratedContext) =>
  routesOf(await generatedContract(context, isContract));

/**
 * A managed client of the contract that `tinfra generate` writes from the `source` of the binding,
 * so the configuration imports nothing generated. The test reads it as `unknown`; give it its type
 * with `HttpClient<typeof contract>`.
 */
export function bindGenerated<const TEndpoint extends string = never>(
  options: ManagedOptions<TEndpoint> = {},
) {
  const { connect, endpoint } = managed(options);
  const create = async (
    outputs: Readonly<Record<string, string>>,
    // Written out: a consumer's declarations have to name it.
    context: {
      readonly binding: string;
      readonly outputRoot: string;
      readonly outputProject?: string;
    },
  ): Promise<unknown> => connect(outputs, await generatedContract(context, isContract));
  const factory = Object.assign(create, { endpoint, scoped: viewOfGenerated });
  return Object.defineProperty(factory, OPERATIONS, { value: generatedOperations });
}
