import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { HttpCredentials } from '../../../../protocols/clients/http';
import type { ManifestOperation, ManifestService } from './model';
import {
  requestBody,
  requestHeaders,
  requestParameters,
  validators,
  type ResolveValidator,
} from './validators';

interface ClientInput {
  readonly path?: unknown;
  readonly query?: unknown;
  readonly body?: unknown;
  readonly headers?: unknown;
}
type ManifestClient = Record<
  string,
  (input?: ClientInput, signal?: AbortSignal) => Promise<unknown>
>;

// responseValidators conserva únicamente estados declarados con sus validadores.
function responseValidators(operation: ManifestOperation, resolve: ResolveValidator) {
  const responses = new Map<number, StandardSchemaV1 | undefined>();
  for (const { status, schema } of operation.responses) {
    if (!Number.isInteger(status) || status < 200 || status > 599 || responses.has(status))
      throw new Error(`Invalid response in client operation ${operation.id}: ${status}`);
    responses.set(status, schema === undefined ? undefined : resolve(schema));
  }
  if (![...responses.keys()].some((status) => status < 300))
    throw new Error(`No successful response for ${operation.id}`);
  return Object.fromEntries(responses);
}

function validateClientOperation(operation: ManifestOperation): void {
  if (
    !/^[A-Za-z_$][\w$]*$/.test(operation.id) ||
    !/^\/(?:(?:[A-Za-z0-9_-]+|\{[A-Za-z_][A-Za-z0-9_]*\})(?:\/(?:[A-Za-z0-9_-]+|\{[A-Za-z_][A-Za-z0-9_]*\}))*\/?)?$/.test(
      operation.path,
    ) ||
    ((operation.method === 'GET' || operation.method === 'DELETE') && operation.body !== undefined)
  )
    throw new Error(`Invalid client operation ${operation.id}`);
}

/** Every location has a validator, so a manifest client always takes its input. */
interface BoundOperation {
  readonly method: ManifestOperation['method'];
  readonly path: string;
  readonly input: Record<'path' | 'query' | 'body' | 'headers', StandardSchemaV1>;
  readonly responses: Record<number, StandardSchemaV1 | undefined>;
}

function bindOperation(operation: ManifestOperation, resolve: ResolveValidator): BoundOperation {
  validateClientOperation(operation);
  const placeholders = [...operation.path.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
  const params = operation.params ?? [];
  if (
    new Set(placeholders).size !== placeholders.length ||
    params.length !== placeholders.length ||
    params.some((param) => !placeholders.includes(param.name))
  )
    throw new Error(`Invalid client parameters ${operation.id}`);
  return {
    method: operation.method,
    path: operation.path,
    input: {
      path: requestParameters(
        params.map((param) => ({ ...param, required: true })),
        resolve,
      ),
      query: requestParameters(operation.query ?? [], resolve),
      body: requestBody(operation.body, resolve),
      headers: requestHeaders(operation.headers ?? [], resolve),
    },
    responses: responseValidators(operation, resolve),
  };
}

// bindService valida el contrato y delega la serialización y el transporte al adaptador HTTP.
export async function bindService(
  baseUrl: string,
  service: ManifestService,
  credentials?: HttpCredentials,
): Promise<ManifestClient> {
  const resolve = validators(service.definitions);
  const contract: Record<string, BoundOperation> = Object.fromEntries(
    service.operations.map((operation) => [operation.id, bindOperation(operation, resolve)]),
  );
  if (Object.keys(contract).length !== service.operations.length)
    throw new Error('Duplicate project client operation');
  // Load the HTTP adapter only when a client is bound.
  const { createOperationClient } = await import('../../../../protocols/clients/http/client');
  const client = createOperationClient({
    baseUrl,
    contract,
    ...(credentials === undefined ? {} : { credentials }),
    fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
  });
  return Object.fromEntries(
    Object.entries(client).map(([id, operation]) => [
      id,
      (input?: ClientInput, signal?: AbortSignal) =>
        operation.result(input, signal ? { signal } : undefined),
    ]),
  );
}
