import { Effect } from 'effect';
import { attempt, run } from '../driver';
import type { Locator, WebBrowser, WebContext, WebElement, WebPage as DriverPage } from '../driver';
import { observer } from '../exchange';
import type { BrowserObserver } from '../exchange';
import { createRequestLog } from '../observation';
import type { ObserveOptions, RawWebEvent, RequestLog } from '../observation';

/** How to open a page. */
export interface PageOptions {
  /** Where relative navigation starts; every `goto` path is resolved against it. */
  readonly baseUrl: string;
  /** What the page's request log keeps. */
  readonly observe?: ObserveOptions;
}

/** A page in a context of its own, with the log of what its browser sent. */
export interface ObservedPage<Native = unknown> extends AsyncDisposable, BrowserObserver {
  readonly bodyCapabilities: WebBrowser['bodyCapabilities'];
  /** The driver's own page object. */
  readonly native: Native;
  readonly requests: RequestLog;
  /** @param path - Resolved against the base URL, so `/users` keeps the origin and replaces the path. */
  goto(path: string, options?: { readonly signal?: AbortSignal }): Promise<void>;
  locate(locator: Locator): WebElement;
  url(): string;
  /** Closes the page's context. Idempotent. */
  close(): Promise<void>;
}

/** Observes the page against the origin it is on; before it has one, against the base URL's. */
function observed(page: DriverPage, base: URL) {
  return observer({
    capture: page.exchanges,
    // Read for each observation: the page may have moved.
    get origin() {
      const now = page.url();
      const origin = URL.canParse(now) ? new URL(now).origin : 'null';
      return origin === 'null' ? base.origin : origin;
    },
  }).observe;
}

/** Feeds the log from the context's events; the returned function waits for them to end. */
function drain(context: WebContext, record: (event: RawWebEvent) => void): () => Promise<void> {
  const outcome: { error?: unknown; failed?: true } = {};
  const done = (async () => {
    for await (const event of context.events) record(event);
  })().catch((error: unknown) => {
    outcome.failed = true;
    outcome.error = error;
  });
  return async () => {
    await done;
    if (outcome.failed) throw outcome.error;
  };
}

/**
 * Opens a page in a new context and records what its browser sends.
 *
 * @throws TypeError If the base URL is not absolute; RangeError for invalid `observe` limits.
 * @remarks If the page cannot be opened, the context is closed before the failure is reported.
 */
export function openPage<Native>(
  browser: WebBrowser<Native>,
  options: PageOptions,
): Promise<ObservedPage<Native>> {
  return run(
    Effect.gen(function* () {
      const base = yield* Effect.try({ try: () => new URL(options.baseUrl), catch: (e) => e });
      const { log, record } = yield* Effect.try({
        try: () => createRequestLog(options.observe),
        catch: (error) => error,
      });
      if (options.observe?.bodies) {
        const missing = (['request', 'response'] as const).filter(
          (direction) => !browser.bodyCapabilities[direction],
        );
        if (missing.length) {
          return yield* Effect.fail(new Error(`Body capture unavailable: ${missing.join(', ')}`));
        }
      }
      const context = yield* attempt(() =>
        browser.newContext(
          options.observe?.bodies ? { bodies: options.observe.bodies } : undefined,
        ),
      );
      const settled = drain(context, record);
      const closeContext = async () => {
        await context.close();
        await settled();
      };
      // The failure to open is what is reported; a second failure while cleaning up is not.
      const page = yield* attempt(() => context.newPage()).pipe(
        Effect.onError(() => Effect.ignore(attempt(closeContext))),
      );
      let closing: Promise<void> | undefined;
      const close = () => (closing ??= closeContext());
      return {
        bodyCapabilities: browser.bodyCapabilities,
        native: page.native,
        requests: log,
        observe: observed(page, base),
        goto: (path, gotoOptions) => page.goto(new URL(path, base).href, gotoOptions),
        locate: (locator) => page.locate(locator),
        url: () => page.url(),
        close,
        [Symbol.asyncDispose]: close,
      };
    }),
  );
}
