import { Effect } from 'effect';
import type {
  ExecutableOperation,
  HttpContract,
  HttpInput,
  HttpOperation,
} from '../../../contracts/http';
import { interpolatePath, serializeBody, serializeHeaders, serializeQuery } from '../request';
import { validate } from '../validation';
import { createCall, createRaw, createResult } from './execute';
import type { HttpClient, HttpClientOptions, HttpRequestOptions } from './types';
export type {
  HttpClient,
  HttpClientOptions,
  HttpCredentials,
  HttpRequestOptions,
  HttpOperationResult,
  HttpRawResult,
} from './types';

/** The fetch every client of one server goes through: same origin, configured credentials. */
export function createTransport(options: Omit<HttpClientOptions, 'contract'>) {
  if (options.credentials?.type === 'api-key' && options.credentials.in !== 'header')
    throw new TypeError('Only header API key credentials are supported');
  const baseUrl = new URL(options.baseUrl);
  if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
  const fetcher = options.fetch ?? globalThis.fetch;
  return (path: string, init: RequestInit): Promise<Response> => {
    const url = new URL(path.replace(/^\//, ''), baseUrl);
    if (url.origin !== baseUrl.origin || url.username || url.password)
      throw new TypeError('HTTP operation URL must remain on the configured origin');
    const credentials = options.credentials;
    if (credentials === undefined) return fetcher(url, init);
    const headers = new Headers(init.headers);
    if (credentials.type === 'bearer') {
      if (headers.has('authorization')) throw new TypeError('Authorization header already set');
      headers.set('authorization', `Bearer ${credentials.token}`);
    } else {
      if (headers.has(credentials.name)) throw new TypeError('Credential header already set');
      headers.set(credentials.name, credentials.value);
    }
    return fetcher(url, { ...init, headers, redirect: 'error' });
  };
}

export function createHttpClient<const TContract extends HttpContract = Record<string, never>>(
  options: HttpClientOptions<TContract>,
): HttpClient<TContract> {
  const transport = createTransport(options);
  const get = (path: string, requestOptions?: HttpRequestOptions): Promise<Response> =>
    transport(path, { method: 'GET', signal: requestOptions?.signal ?? null });

  const send = createRequestSender(options.contract, transport);
  const call = createCall<TContract>(send);
  const result = createResult<TContract>(send);
  const raw = createRaw(send);
  return { get, call, result, raw };
}

type Transport = (path: string, init: RequestInit) => Promise<Response>;

function isOptions(value: unknown): value is HttpRequestOptions | undefined {
  return (
    value === undefined ||
    (typeof value === 'object' &&
      value !== null &&
      !('path' in value) &&
      !('query' in value) &&
      !('headers' in value) &&
      !('body' in value))
  );
}

const locations = ['path', 'query', 'headers', 'body'] as const;

function validateInputShape(input: unknown, structured: HttpInput): object | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    throw new TypeError('HTTP operation input must be an object');
  for (const key of Object.keys(input)) {
    if (!locations.some((location) => location === key) || !Object.hasOwn(structured, key))
      throw new TypeError(`Unexpected HTTP input location: ${key}`);
  }
  return input;
}

export function structuredValues(structured: HttpInput, input: unknown, skip: boolean) {
  return Effect.gen(function* () {
    const checked = yield* Effect.try({
      try: () => validateInputShape(input, structured),
      catch: (error) => error,
    });
    const values: Record<string, unknown> = {};
    for (const location of locations) {
      const schema = structured[location];
      if (schema === undefined) continue;
      const value: unknown = checked === undefined ? undefined : Reflect.get(checked, location);
      values[location] = skip
        ? value
        : yield* Effect.tryPromise({
            try: () => validate(schema, value, 'request'),
            catch: (error) => error,
          });
    }
    return values;
  });
}

function inputValues(operation: HttpOperation, input: unknown, skip: boolean) {
  if (operation.input !== undefined) return structuredValues(operation.input, input, skip);
  const schema = operation.params;
  if (schema === undefined) return Effect.succeed({});
  if (skip) return Effect.succeed({ path: input });
  return Effect.map(
    Effect.tryPromise({ try: () => validate(schema, input, 'request'), catch: (error) => error }),
    (path) => ({ path }),
  );
}

function prepareHeaders(headers: Headers, body: string | undefined): void {
  if (body === undefined) return;
  const contentType = headers.get('content-type');
  if (contentType !== null && !/^application\/(?:json|[^;]+\+json)(?:\s*;|$)/i.test(contentType))
    throw new TypeError('HTTP JSON body requires a JSON content type');
  if (contentType === null) headers.set('content-type', 'application/json');
}

export function prepareRequest(
  operation: Pick<ExecutableOperation, 'method' | 'path'>,
  values: Record<string, unknown>,
  signal: AbortSignal | undefined,
) {
  if (operation.path.includes('#'))
    throw new TypeError('HTTP operation paths cannot contain fragments');
  const path = interpolatePath(operation.path, values.path);
  const query = serializeQuery(values.query);
  const headers = serializeHeaders(values.headers);
  const body = serializeBody(values.body);
  prepareHeaders(headers, body);
  if (body !== undefined && operation.method === 'GET')
    throw new TypeError('GET requests cannot have a body');
  return {
    path: query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path,
    init: {
      method: operation.method,
      headers,
      ...(body === undefined ? {} : { body }),
      signal: signal ?? null,
    },
  };
}

function sendOperation(
  context: { contract: HttpContract | undefined; transport: Transport },
  name: string,
  inputOrOptions: unknown,
  maybeOptions: HttpRequestOptions | undefined,
) {
  return Effect.gen(function* () {
    const operation = context.contract?.[name];
    if (operation === undefined)
      return yield* Effect.fail(new TypeError(`Unknown HTTP operation: ${name}`));
    const hasInput = operation.params !== undefined || operation.input !== undefined;
    const options = !hasInput && isOptions(inputOrOptions) ? inputOrOptions : maybeOptions;
    const skip = options?.validateRequest === false;
    const values = yield* inputValues(operation, inputOrOptions, skip);
    const request = yield* Effect.try({
      try: () => prepareRequest(operation, values, options?.signal),
      catch: (error) => error,
    });
    const response = yield* Effect.tryPromise({
      try: () => context.transport(request.path, request.init),
      catch: (error) => error,
    });
    return {
      operation,
      response,
      requestValidation: !hasInput
        ? ('not-applicable' as const)
        : skip
          ? ('skipped' as const)
          : ('valid' as const),
    };
  });
}

export function createRequestSender(contract: HttpContract | undefined, transport: Transport) {
  const context = { contract, transport };
  return (name: string, inputOrOptions?: unknown, maybeOptions?: HttpRequestOptions) =>
    sendOperation(context, name, inputOrOptions, maybeOptions);
}
