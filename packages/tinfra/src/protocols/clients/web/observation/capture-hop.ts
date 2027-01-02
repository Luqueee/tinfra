import type { ExchangeEnd, ExchangeSlot, ExchangeSource } from './exchange';
import type { NetworkResponse, NetworkSession } from './capture-events';

/** One claimed request, up to the redirect or the end of its response. */
export interface Hop {
  readonly slot: ExchangeSlot;
  readonly requestContentType?: string;
  readonly hasPostData: boolean;
  response?: NetworkResponse;
  expectsExtra?: boolean;
  servedFromCache?: boolean;
  finished?: boolean;
  bytes: number;
}

/** The slot, deaf once its capture was disposed: a body may still be on its way. */
export function whileOpen(slot: ExchangeSlot, open: () => boolean): ExchangeSlot {
  return {
    request: slot.request,
    response: slot.response,
    complete: (exchange) => {
      if (open()) slot.complete(exchange);
    },
    fail: (error) => {
      if (open()) slot.fail(error);
    },
  };
}

export function contentType(headers: Readonly<Record<string, string>>): string | undefined {
  return Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1];
}

/** Whether the headers alone are the whole response. */
export function bodiless({ status, headers }: NetworkResponse): boolean {
  if (status === 204 || status === 205 || status === 304) return true;
  return Object.entries(headers).some(
    ([name, value]) => name.toLowerCase() === 'content-length' && value === '0',
  );
}

// A missing cache or worker flag proves nothing: `network` needs the status read off the wire.
function source(hop: Hop, response: NetworkResponse, wire: number | undefined): ExchangeSource {
  if (response.fromServiceWorker) return 'service-worker';
  if (wire === 304 && response.status !== 304) return 'revalidated';
  if (hop.servedFromCache || response.fromDiskCache || response.fromPrefetchCache) return 'cache';
  return wire === response.status ? 'network' : 'unknown';
}

function end(hop: Hop, response: NetworkResponse, wire: number | undefined) {
  const type = contentType(response.headers);
  return {
    status: response.status,
    source: source(hop, response, wire),
    ...(hop.requestContentType ? { requestContentType: hop.requestContentType } : {}),
    ...(type ? { responseContentType: type } : {}),
  };
}

/** A redirect response cannot be read back: only its status and provenance are known. */
export function redirected(hop: Hop, response: NetworkResponse, wire: number | undefined): void {
  if (hop.slot.request || hop.slot.response)
    hop.slot.fail(new Error(`a ${response.status} redirect has no bounded bodies to read`));
  else hop.slot.complete(end(hop, response, wire));
}

interface Reading {
  readonly session: NetworkSession;
  readonly requestId: string;
  readonly maxBytes: number;
}

function decoded(text: string, base64: boolean | undefined, maxBytes: number): Uint8Array {
  const bytes = Buffer.from(text, base64 ? 'base64' : 'utf8');
  if (bytes.byteLength > maxBytes) throw new Error(`a body exceeds ${maxBytes} bytes`);
  return bytes;
}

async function requestBody(hop: Hop, { session, requestId, maxBytes }: Reading) {
  if (!hop.hasPostData) return new Uint8Array();
  const read = await session.requestBody(requestId);
  return decoded(read.postData, read.base64Encoded, maxBytes);
}

async function responseBody(response: NetworkResponse, hop: Hop, reading: Reading) {
  const { session, requestId, maxBytes } = reading;
  // The browser keeps no resource for a response that has no content.
  if (hop.bytes === 0 && bodiless(response)) return new Uint8Array();
  const read = await session.responseBody(requestId);
  return decoded(read.body, read.base64Encoded, maxBytes);
}

async function bodies(hop: Hop, response: NetworkResponse, reading: Reading) {
  const request = hop.slot.request ? await requestBody(hop, reading) : undefined;
  const received = hop.slot.response ? await responseBody(response, hop, reading) : undefined;
  return {
    ...(request ? { requestBody: request } : {}),
    ...(received ? { responseBody: received } : {}),
  };
}

/** Reads what the slot asked for, while the browser still holds it. */
export async function finished(hop: Hop, wire: number | undefined, reading: Reading) {
  const { response, slot } = hop;
  if (!response) return slot.fail(new Error('the request ended without a response'));
  if (slot.request && /^multipart\//i.test(hop.requestContentType ?? ''))
    return slot.fail(
      new Error('a multipart request body cannot be read whole: the browser leaves out its files'),
    );
  try {
    const read: Partial<ExchangeEnd> = await bodies(hop, response, reading);
    slot.complete({ ...end(hop, response, wire), ...read });
  } catch (cause) {
    const message = `the browser could not give a complete body within ${reading.maxBytes} bytes`;
    slot.fail(new Error(message, { cause }));
  }
}
