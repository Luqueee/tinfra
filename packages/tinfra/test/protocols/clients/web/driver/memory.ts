import type {
  ExchangeCapture,
  RawWebEvent,
  WebBrowser,
  WebContext,
  WebDriver,
  WebPage,
} from '../../../../../src/protocols/clients/web';

/** Ways the fixture can break a rule of the port, one at a time. */
export interface Faults {
  /** The second `close` of a browser throws. */
  readonly secondBrowserCloseThrows?: true;
  /** The second `close` of a context throws. */
  readonly secondContextCloseThrows?: true;
  /** Closing a context leaves its events open. */
  readonly eventsNeverEnd?: true;
  /** A launch resolves even though its signal aborted. */
  readonly ignoreAbort?: true;
  /** An aborted launch leaves its browser open. */
  readonly leakOnAbort?: true;
  /** Every event goes to every context. */
  readonly shareEvents?: true;
  /** Pages declare exchange capture, which never reports. */
  readonly deafCapture?: true;
  /** `newPage` rejects. */
  readonly newPageFails?: true;
}

/** What `native` is for the fixture's pages. */
export interface Native {
  readonly visited: string[];
}

class Channel<T> implements AsyncIterable<T> {
  readonly #queue: T[] = [];
  readonly #waiting: ((result: IteratorResult<T>) => void)[] = [];
  #ended = false;

  push(value: T): void {
    const waiting = this.#waiting.shift();
    if (waiting) waiting({ value, done: false });
    else this.#queue.push(value);
  }

  end(): void {
    this.#ended = true;
    for (const waiting of this.#waiting.splice(0)) waiting({ value: undefined, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const value = this.#queue.shift();
        if (value !== undefined) return Promise.resolve({ value, done: false });
        if (this.#ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => this.#waiting.push(resolve));
      },
    };
  }
}

export interface MemoryDriver {
  readonly driver: WebDriver<Native>;
  /** Browsers and contexts not yet closed, plus launches that never got to finish. */
  readonly open: () => number;
  /** Sends an event to the newest context, or to all of them with `shareEvents`. */
  readonly emit: (event: RawWebEvent) => void;
  /** Contexts closed so far. */
  readonly closedContexts: () => number;
}

interface State {
  open: number;
  closed: number;
  readonly channels: Channel<RawWebEvent>[];
}

const unavailable = () => Promise.reject(new Error('the fixture has no elements'));

const deafCapture: ExchangeCapture = {
  bodies: { request: true, response: true },
  arm: () => Promise.resolve({ [Symbol.asyncDispose]: () => Promise.resolve() }),
};

function page(push: (event: RawWebEvent) => void, faults: Faults): Promise<WebPage<Native>> {
  if (faults.newPageFails) return Promise.reject(new Error('newPage failed'));
  const native: Native = { visited: [] };
  return Promise.resolve({
    native,
    goto(url) {
      native.visited.push(url);
      const id = `r${native.visited.length}`;
      push({ kind: 'request', id, method: 'GET', url, resource: 'document', headers: {} });
      return Promise.resolve();
    },
    // A deaf capture is only reached by a page whose button can be clicked.
    locate: () => ({
      click: faults.deafCapture ? () => Promise.resolve() : unavailable,
      fill: unavailable,
      text: unavailable,
      waitFor: unavailable,
    }),
    enumerate: async () => ({
      elements: [],
      links: [],
      elementsTruncated: false,
      linksTruncated: false,
    }),
    url: () => native.visited.at(-1) ?? 'about:blank',
    ...(faults.deafCapture ? { exchanges: deafCapture } : {}),
  });
}

function deliver(state: State, faults: Faults, event: RawWebEvent, own: Channel<RawWebEvent>[]) {
  for (const channel of faults.shareEvents ? state.channels : own) channel.push(event);
}

function context(state: State, faults: Faults): WebContext<Native> {
  const channel = new Channel<RawWebEvent>();
  state.channels.push(channel);
  state.open += 1;
  let closed = false;
  const close = () => {
    if (closed && faults.secondContextCloseThrows)
      return Promise.reject(new Error('already closed'));
    if (closed) return Promise.resolve();
    closed = true;
    state.open -= 1;
    state.closed += 1;
    if (!faults.eventsNeverEnd) channel.end();
    return Promise.resolve();
  };
  return {
    events: channel,
    newPage: () => page((event) => deliver(state, faults, event, [channel]), faults),
    close,
    [Symbol.asyncDispose]: close,
  };
}

function browser(state: State, faults: Faults): WebBrowser<Native> {
  let closed = false;
  const contexts: WebContext<Native>[] = [];
  const self: WebBrowser<Native> = {
    bodyCapabilities: { request: false, response: false },
    newContext(options) {
      if (options?.bodies)
        return Promise.reject(new Error('Body capture unavailable: request, response'));
      const opened = context(state, faults);
      contexts.push(opened);
      return Promise.resolve(opened);
    },
    async close() {
      if (closed) {
        if (faults.secondBrowserCloseThrows) throw new Error('already closed');
        return;
      }
      closed = true;
      state.open -= 1;
      await Promise.all(contexts.map((opened) => opened.close()));
    },
    [Symbol.asyncDispose]: () => self.close(),
  };
  return self;
}

/** An in-memory driver that exercises the port; it is a fixture, not an engine. */
export function memoryDriver(faults: Faults = {}): MemoryDriver {
  const state: State = { open: 0, closed: 0, channels: [] };
  const driver: WebDriver<Native> = {
    name: 'memory',
    bodyCapabilities: { request: false, response: false },
    async launch(_options, { signal }) {
      state.open += 1;
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal.aborted && !faults.ignoreAbort) {
        if (!faults.leakOnAbort) state.open -= 1;
        throw signal.reason;
      }
      return browser(state, faults);
    },
  };
  return {
    driver,
    open: () => state.open,
    closedContexts: () => state.closed,
    emit: (event) => deliver(state, faults, event, state.channels.slice(-1)),
  };
}
