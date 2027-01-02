import { Effect } from 'effect';
import type { HttpContract, HttpOperation } from '../../../contracts/http';
import type { Classified } from '../../../checks';
import { HttpValidationError } from '../validation';
import { createTransport, prepareRequest, structuredValues } from './connection';
import {
  brokenResponse,
  callFailure,
  cancelled,
  classified,
  fetchFailure,
  HttpStatusError,
  type Attempt,
  type Reached,
} from './errors';
import { executeRequest, runAbortable } from './execute';
import type {
  HttpClient,
  HttpClientOptions,
  HttpExchange,
  HttpRequestOptions,
  HttpRawClient,
  RawRequestInit,
} from './types';

interface Connection {
  readonly transport: ReturnType<typeof createTransport>;
  /** Ends every call of a scoped view with its owner. */
  readonly lifetime: AbortSignal | undefined;
}
interface Target {
  readonly connection: Connection;
  readonly operation: HttpOperation;
  readonly subject: string;
}
type Mode = 'checked' | 'exchange';
type AttemptOptions = HttpRequestOptions & { readonly validateRequest?: boolean };

const clients = new WeakMap<
  object,
  { connection: Connection; contract: HttpContract | undefined }
>();

function anySignal(...items: readonly (AbortSignal | undefined)[]): AbortSignal | undefined {
  const signals = items.filter((item) => item !== undefined);
  return signals.length > 1 ? AbortSignal.any(signals) : signals[0];
}

function attemptSignal(
  lifetime: AbortSignal | undefined,
  signal: AbortSignal | undefined,
  timeoutMs: number | undefined,
): Attempt {
  const deadline = timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs);
  return { signal: anySignal(lifetime, signal, deadline), deadline };
}

function fetchResponse(
  connection: Connection,
  subject: string,
  request: { readonly path: string; readonly init: RequestInit },
  reached: Reached,
) {
  return Effect.tryPromise({
    try: async () => {
      reached.sent = true;
      const response = await connection.transport(request.path, request.init);
      reached.status = response.status;
      return response;
    },
    catch: (error) => fetchFailure(error, subject, connection.transport.origin),
  });
}

function statusMismatch(expected: readonly string[], actual: number): string {
  return `expected HTTP ${expected.join(' or ') || '2xx'}, got ${actual}`;
}

function isOptions(value: unknown): value is AttemptOptions | undefined {
  return value === undefined || (typeof value === 'object' && value !== null);
}

/** The declaration, not the values, says whether the first argument is the input. */
function attemptArguments(operation: HttpOperation, args: readonly unknown[], mode: Mode) {
  const [input, options] = operation.input === undefined ? [undefined, args[0]] : args;
  if (!isOptions(options)) throw new TypeError('HTTP request options must be an object');
  const skip = mode === 'exchange' && options?.validateRequest === false;
  const validation = skip ? ('skipped' as const) : ('valid' as const);
  return {
    input,
    options,
    skip,
    requestValidation: operation.input === undefined ? ('not-applicable' as const) : validation,
  };
}

function exchange(target: Target, args: readonly unknown[], mode: Mode) {
  const { connection, operation, subject } = target;
  const { input, options, skip, requestValidation } = attemptArguments(operation, args, mode);
  const attempt = attemptSignal(connection.lifetime, options?.signal, options?.timeoutMs);
  const { signal } = attempt;
  if (signal?.aborted) throw cancelled(signal.reason);
  const reached: Reached = { sent: false };
  const sent = Effect.gen(function* () {
    const values = yield* structuredValues(operation.input ?? {}, input, skip);
    const request = yield* Effect.try({
      try: () => prepareRequest(operation, values, signal),
      catch: (error) => error,
    });
    const response = yield* fetchResponse(connection, subject, request, reached);
    return { operation, response, requestValidation };
  });
  return executeRequest(sent, signal).catch((error: unknown) => {
    throw callFailure(error, attempt, subject, reached);
  });
}

/** Names the operation in a failure of its contract; never a payload, header or URL. */
async function send(
  target: Target,
  args: readonly unknown[],
  mode: Mode,
): Promise<HttpExchange & Partial<Classified>> {
  const { operation, subject } = target;
  const outcome = await exchange(target, args, mode).catch((error: unknown) => {
    // Not an assignment: an error of the author's schema may be frozen.
    if (HttpValidationError.is(error))
      Reflect.set(error, 'message', `${subject}: ${error.message}`);
    throw error;
  });
  const { response, body, requestValidation, responseValidation } = outcome;
  const result = { response, body, requestValidation, responseValidation };
  if (responseValidation.ok) return result;
  const thrown = responseValidation.error;
  const undeclared = HttpStatusError.is(thrown);
  // An unsuccessful status that nobody declared already says how the call ended.
  const broken = undeclared && !response.ok ? undefined : brokenResponse(response.status);
  const error = broken === undefined ? thrown : classified(thrown, broken, response);
  const message = undeclared
    ? statusMismatch(Object.keys(operation.responses), response.status)
    : `HTTP ${response.status}: ${error.message}`;
  Reflect.set(error, 'message', `${subject}: ${message}`);
  return {
    ...result,
    responseValidation: { ok: false, error },
    ...(broken === undefined ? {} : { '~outcome': broken }),
  };
}

function assertable<R extends { readonly status: number }>(branch: R, subject: string) {
  const result = {
    ...branch,
    expectStatus(status: number) {
      if (branch.status === status) return result;
      // A bodiless copy: printing the failure must not show headers, URL or payload.
      const error = new HttpStatusError(new Response(null, { status: branch.status }));
      error.message = `${subject}: ${statusMismatch([String(status)], branch.status)}`;
      throw error;
    },
  };
  return result;
}

async function resultOf(target: Target, args: readonly unknown[]) {
  const { response, body, responseValidation } = await send(target, args, 'checked');
  if (!responseValidation.ok) throw responseValidation.error;
  const { ok, status } = response;
  return assertable({ ok, status, data: responseValidation.data, response, body }, target.subject);
}

async function call(target: Target, args: readonly unknown[]): Promise<unknown> {
  const { ok, status, data, response } = await resultOf(target, args);
  if (ok) return data;
  const error = new HttpStatusError(response, data);
  const success = Object.keys(target.operation.responses).filter((code) => code.startsWith('2'));
  error.message = `${target.subject}: ${statusMismatch(success, status)}`;
  throw error;
}

function rawClient(connection: Connection): HttpRawClient {
  const request = async (path: string, init: RawRequestInit = {}): Promise<Response> => {
    const { signal, timeoutMs, ...rest } = init;
    const attempt = attemptSignal(connection.lifetime, signal, timeoutMs);
    if (attempt.signal?.aborted) throw cancelled(attempt.signal.reason);
    const sent = { path, init: { ...rest, signal: attempt.signal ?? null } };
    const subject = 'HTTP request';
    const reached: Reached = { sent: false };
    const response = fetchResponse(connection, subject, sent, reached);
    return runAbortable(response, attempt.signal).catch((error: unknown) => {
      throw callFailure(error, attempt, subject, reached);
    });
  };
  return Object.freeze({
    get: (path: string, options?: HttpRequestOptions) =>
      request(path, { ...options, method: 'GET' }),
    request,
  });
}

function bind(connection: Connection, contract: HttpContract | undefined): object {
  const client =
    contract === undefined
      ? rawClient(connection)
      : Object.freeze(
          Object.fromEntries(
            Object.entries(contract).map(([name, operation]) => {
              const subject = `${name} ${operation.method} ${operation.path}`;
              const target = { connection, operation, subject };
              const handle = Object.freeze({
                call: (...args: unknown[]) => call(target, args),
                result: (...args: unknown[]) => resultOf(target, args),
                exchange: (...args: unknown[]) => send(target, args, 'exchange'),
              });
              return [name, handle];
            }),
          ),
        );
  clients.set(client, { connection, contract });
  return client;
}

function bound(client: object) {
  const found = clients.get(client);
  if (found === undefined) throw new TypeError('Not an HTTP client');
  return found;
}

export function createOperationClient<const TContract extends HttpContract>(
  options: HttpClientOptions & { readonly contract: TContract },
): HttpClient<TContract>;
export function createOperationClient(
  options: HttpClientOptions & { readonly contract?: never },
): HttpRawClient;
export function createOperationClient(
  options: HttpClientOptions & { readonly contract?: HttpContract },
): unknown {
  return bind({ transport: createTransport(options), lifetime: undefined }, options.contract);
}

/** The raw interface of a client: no contract, same connection. */
export function operationTransport(client: object): HttpRawClient {
  return rawClient(bound(client).connection);
}

/** A view of `client` whose calls also end when `lifetime` aborts. */
export function scopeOperationClient<TClient extends object>(
  client: TClient,
  lifetime: AbortSignal,
): TClient;
export function scopeOperationClient(client: object, lifetime: AbortSignal): object {
  const { connection, contract } = bound(client);
  const scoped = anySignal(connection.lifetime, lifetime);
  return bind({ transport: connection.transport, lifetime: scoped }, contract);
}
