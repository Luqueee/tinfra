// The members of `http`: declarations of functions, so a `declaration: true` consumer can name them.
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ValidateFunction } from 'ajv/dist/2020.js';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { HttpContract } from '../../../contracts/http';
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

/** Where the generated contract of a binding is; the runtime knows it when it makes the client. */
interface GeneratedContext {
  readonly binding: string;
  readonly outputRoot: string;
  readonly outputProject?: string;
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
  return Object.assign(create, { endpoint, scoped: viewOfClient<HttpClient<TContract>> });
}

function isContractModule(
  value: unknown,
  binding: string,
): value is { readonly contract: HttpContract } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'format' in value &&
    value.format === 1 &&
    'binding' in value &&
    value.binding === binding &&
    'contract' in value &&
    typeof value.contract === 'object'
  );
}

async function generatedContract(context: GeneratedContext): Promise<HttpContract> {
  const { binding, outputRoot, outputProject = process.cwd() } = context;
  const file = resolve(outputProject, outputRoot, 'contracts', `${binding}.mjs`);
  const again = `Run tinfra generate ${binding}.`;
  await access(file).catch((cause: unknown) => {
    throw new Error(`Cannot read the generated contract of "${binding}" at ${file}. ${again}`, {
      cause,
    });
  });
  // Vite, not `import()`: the architecture rules refuse computed paths. A regenerated module loads anew.
  const { loadConfigFromFile } = await import('vite');
  const env = { command: 'serve', mode: 'test' } as const;
  const loaded = (await loadConfigFromFile(env, file, outputProject, 'silent'))?.config;
  if (!isContractModule(loaded, binding))
    throw new Error(`${file} is not the generated contract of "${binding}". ${again}`);
  return loaded.contract;
}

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
  ): Promise<unknown> => connect(outputs, await generatedContract(context));
  return Object.assign(create, { endpoint, scoped: viewOfGenerated });
}
