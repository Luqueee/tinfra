// The port of passive exchange capture: what a driver implements, and what it reports.
import type { Headers } from './model';

/** How a response reached the page. `unknown` means the browser did not prove any of the rest. */
export type ExchangeSource = 'network' | 'cache' | 'revalidated' | 'service-worker' | 'unknown';

/** A request, at the moment the browser starts it. A redirect starts one per hop. */
export interface ExchangeRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
}

/** A finished exchange. A body is present exactly when its slot asked for it. */
export interface ExchangeEnd {
  readonly status: number;
  readonly source: ExchangeSource;
  readonly requestContentType?: string;
  readonly responseContentType?: string;
  /** Complete and decompressed, within the armed limit. */
  readonly requestBody?: Uint8Array;
  readonly responseBody?: Uint8Array;
}

/** The claim of one request: which bodies to collect, and where its outcome goes. */
export interface ExchangeSlot {
  readonly request: boolean;
  readonly response: boolean;
  complete(end: ExchangeEnd): void;
  /** The exchange failed, or what was asked of it cannot be proved. */
  fail(error: Error): void;
}

export interface ExchangeListener {
  /** Called at native request start; `undefined` leaves the request alone. */
  started(request: ExchangeRequest): ExchangeSlot | undefined;
  /** Capture can no longer be trusted: the page closed or crashed. */
  lost(error: Error): void;
}

export interface ExchangeLimits {
  /** Decompressed bytes of one body, enforced while it is collected. */
  readonly maxBodyBytes: number;
  /** Requests the observation expects. */
  readonly slots: number;
  /** Events kept for requests not yet known. */
  readonly maxPendingEvents: number;
  /** Bytes the browser may buffer for one slot. */
  readonly bufferBytes: number;
}

export interface ExchangeCapture {
  /** Directions this engine and transport can bound during collection. */
  readonly bodies: { readonly request: boolean; readonly response: boolean };
  /** Starts capturing. Disposal stops it and releases what it holds. */
  arm(listener: ExchangeListener, limits: ExchangeLimits): Promise<AsyncDisposable>;
}
