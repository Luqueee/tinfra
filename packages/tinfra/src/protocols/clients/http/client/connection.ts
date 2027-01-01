import { Effect } from 'effect';
import type { HttpInput, HttpOperation } from '../../../contracts/http';
import { interpolatePath, serializeBody, serializeHeaders, serializeQuery } from '../request';
import { validate } from '../validation';
import type { HttpClientOptions } from './types';

/** The fetch every client of one server goes through: same origin, configured credentials. */
export function createTransport(options: HttpClientOptions) {
  if (options.credentials?.type === 'api-key' && options.credentials.in !== 'header')
    throw new TypeError('Only header API key credentials are supported');
  const baseUrl = new URL(options.baseUrl);
  if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
  const fetcher = options.fetch ?? globalThis.fetch;
  const transport = (path: string, init: RequestInit): Promise<Response> => {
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
  // Where its requests go. A `fetch` of the caller may send them elsewhere, so it says nothing.
  return Object.assign(transport, { origin: options.fetch ? undefined : baseUrl.origin });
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

function prepareHeaders(headers: Headers, body: string | undefined): void {
  if (body === undefined) return;
  const contentType = headers.get('content-type');
  if (contentType !== null && !/^application\/(?:json|[^;]+\+json)(?:\s*;|$)/i.test(contentType))
    throw new TypeError('HTTP JSON body requires a JSON content type');
  if (contentType === null) headers.set('content-type', 'application/json');
}

export function prepareRequest(
  operation: Pick<HttpOperation, 'method' | 'path'>,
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
