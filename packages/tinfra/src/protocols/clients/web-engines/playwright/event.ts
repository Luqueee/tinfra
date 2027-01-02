import type { BrowserContext, CDPSession, Page, Request, Response } from 'playwright-core';
import { captureNetwork, whileOpen } from '../../web/observation';
import type { NetworkSession } from '../../web/observation';
import type { ExchangeCapture, ExchangeListener, ExchangeSlot } from '../../web/driver';
import type { RawWebEvent, ResourceKind } from '../../web/observation';
import { Events } from '../lifecycle';

class Reporter {
  readonly events = new Events();
  readonly ids = new WeakMap<Request, string>();
  private readonly pending = new Set<Promise<void>>();
  private readonly requests = new WeakMap<Request, Promise<void>>();
  private closing = false;
  private serial = 0;

  private enqueue(make: () => Promise<RawWebEvent>, request?: Request): void {
    const previous = request ? this.requests.get(request) : undefined;
    const task = (previous ?? Promise.resolve())
      .then(async () => this.events.push(await make()))
      .catch((error: unknown) => this.events.fail(error));
    if (request) this.requests.set(request, task);
    this.pending.add(task);
    void task.then(() => this.pending.delete(task));
  }

  headers(source: Request | Response) {
    const available = source.headers();
    return source.allHeaders().then(
      (headers) => (this.closing ? { headers, headersComplete: false as const } : { headers }),
      (error: unknown) => {
        if (
          this.closing &&
          error instanceof Error &&
          error.constructor.name === 'TargetClosedError'
        )
          return { headers: available, headersComplete: false as const };
        throw error;
      },
    );
  }

  stop(): Promise<void> {
    this.closing = true;
    return Promise.all(this.pending).then(() => undefined);
  }

  private id(request: Request): string {
    let value = this.ids.get(request);
    if (!value) {
      value = String(++this.serial);
      this.ids.set(request, value);
    }
    return value;
  }

  readonly request = (r: Request): void => {
    const kind = r.resourceType();
    const resource: ResourceKind =
      kind === 'fetch' || kind === 'xhr' || kind === 'document' ? kind : 'other';
    const headers = this.headers(r).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    const id = this.id(r);
    this.enqueue(async () => {
      const result = await headers;
      if ('error' in result) throw result.error;
      return {
        kind: 'request',
        id,
        method: r.method(),
        url: r.url(),
        resource,
        ...result.value,
      };
    }, r);
  };

  readonly response = (r: Response): void => {
    const req = r.request();
    const headers = this.headers(r).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    const id = this.id(req);
    this.enqueue(async () => {
      const result = await headers;
      if ('error' in result) throw result.error;
      return {
        kind: 'response',
        id,
        method: req.method(),
        url: req.url(),
        status: r.status(),
        ...result.value,
      };
    }, req);
  };

  readonly failed = (r: Request): void => {
    const event = {
      kind: 'failed' as const,
      id: this.id(r),
      method: r.method(),
      url: r.url(),
      error: r.failure()?.errorText ?? 'Request failed',
    };
    this.enqueue(async () => event, r);
  };

  readonly pageError = (error: Error): void => {
    this.enqueue(async () => ({ kind: 'pageerror', message: error.message }));
  };
}

/** Each request retains causal order; independent requests may complete observation out of order. */
export function observeContext(context: BrowserContext) {
  const reporter = new Reporter();
  const pages = new Set<Page>();
  const onPage = (page: Page) => {
    pages.add(page);
    page.on('pageerror', reporter.pageError);
    page.once('close', () => {
      page.off('pageerror', reporter.pageError);
      pages.delete(page);
    });
  };
  context.on('request', reporter.request);
  context.on('response', reporter.response);
  context.on('requestfailed', reporter.failed);
  context.on('page', onPage);
  return {
    events: reporter.events,
    stop: () => {
      context.off('request', reporter.request);
      context.off('response', reporter.response);
      context.off('requestfailed', reporter.failed);
      context.off('page', onPage);
      for (const page of pages) page.off('pageerror', reporter.pageError);
      pages.clear();
      return reporter.stop();
    },
    end: () => reporter.events.end(),
  };
}

/** Calls `lost` if the page goes away; returns the unsubscription. */
function watch(page: Page, lost: (reason: string) => void): () => void {
  const closed = () => lost('the page closed during the observation');
  const crashed = () => lost('the page crashed during the observation');
  page.on('close', closed);
  page.on('crash', crashed);
  return () => {
    page.off('close', closed);
    page.off('crash', crashed);
  };
}

function networkSession(page: Page, session: CDPSession): NetworkSession {
  let unwatch: (() => void) | undefined;
  return {
    listen: (handlers, lost) => {
      unwatch = watch(page, lost);
      session.on('Network.requestWillBeSent', handlers.requestWillBeSent);
      session.on('Network.requestServedFromCache', handlers.requestServedFromCache);
      session.on('Network.responseReceived', handlers.responseReceived);
      session.on('Network.responseReceivedExtraInfo', handlers.responseReceivedExtraInfo);
      session.on('Network.dataReceived', handlers.dataReceived);
      session.on('Network.loadingFinished', handlers.loadingFinished);
      session.on('Network.loadingFailed', handlers.loadingFailed);
    },
    enable: (buffers) => session.send('Network.enable', buffers),
    responseBody: (requestId) => session.send('Network.getResponseBody', { requestId }),
    requestBody: (requestId) => session.send('Network.getRequestPostData', { requestId }),
    detach: async () => {
      unwatch?.();
      // A closed page has already taken its sessions with it.
      if (!page.isClosed()) await session.detach();
    },
  };
}

function claimed(request: Request, slots: WeakMap<Request, ExchangeSlot>): void {
  const slot = slots.get(request);
  if (!slot) return;
  request.response().then(
    (response) => {
      if (!response) return slot.fail(new Error('the request ended without a response'));
      const source = response.fromServiceWorker() ? 'service-worker' : 'unknown';
      slot.complete({ status: response.status(), source });
    },
    (cause: unknown) => slot.fail(new Error('the response could not be read', { cause })),
  );
}

/** Firefox and WebKit: status alone, from the events of the driver. No body can be bounded. */
function statusEvents(page: Page, listener: ExchangeListener): AsyncDisposable {
  const slots = new WeakMap<Request, ExchangeSlot>();
  let open = true;
  const started = (request: Request) => {
    const slot = listener.started({
      method: request.method(),
      url: request.url(),
      headers: request.headers(),
    });
    if (slot)
      slots.set(
        request,
        whileOpen(slot, () => open),
      );
  };
  const ended = (request: Request) => claimed(request, slots);
  const failed = (request: Request) => {
    const reason = request.failure()?.errorText ?? 'a failed request';
    slots.get(request)?.fail(new Error(`the browser reported ${reason}`));
  };
  const unwatch = watch(page, (reason) => listener.lost(new Error(`observe: ${reason}`)));
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', failed);
  return {
    [Symbol.asyncDispose]: async () => {
      open = false;
      unwatch();
      page.off('request', started);
      page.off('requestfinished', ended);
      page.off('requestfailed', failed);
    },
  };
}

/** Bodies are bounded only where the DevTools protocol bounds them: Chromium. */
export function pageExchanges(page: Page): ExchangeCapture {
  const chromium = page.context().browser()?.browserType().name() === 'chromium';
  return {
    bodies: { request: chromium, response: chromium },
    arm: async (listener, limits) => {
      if (!chromium) return statusEvents(page, listener);
      const session = await page.context().newCDPSession(page);
      return captureNetwork(networkSession(page, session), listener, limits);
    },
  };
}
