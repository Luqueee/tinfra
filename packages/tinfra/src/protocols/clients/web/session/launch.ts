import { Effect, Result } from 'effect';
import { attempt, run } from '../driver';
import type { LaunchOptions, WebBrowser, WebDriver } from '../driver';
import { openPage } from './page';
import type { ObservedPage, PageOptions } from './page';

/** What `launch` accepts: the driver's options and a signal that cancels the launch. */
export interface LaunchSettings extends LaunchOptions {
  readonly signal?: AbortSignal;
}

/** A browser started by `launch`. */
export interface LaunchedBrowser<Native = unknown> extends AsyncDisposable {
  readonly bodyCapabilities: WebDriver['bodyCapabilities'];
  /** A page in a context of its own; close it, or dispose it, when the test ends. */
  page(options: PageOptions): Promise<ObservedPage<Native>>;
  /** Idempotent; closes the contexts left open. */
  close(): Promise<void>;
}

/**
 * Starts a browser with a driver.
 *
 * @param driver - The browser technology, for example the result of an engine factory.
 * @param settings - Driver options and an abort signal.
 * @returns The browser; dispose it with `await using` or close it.
 * @throws The reason of `settings.signal` if it aborts before the browser is ready, with the
 * browser closed.
 * @example
 * ```ts
 * tinfra.value('browser', () => launch(driver), { scope: 'session' });
 * ```
 */
export function launch<Native>(
  driver: WebDriver<Native>,
  settings: LaunchSettings = {},
): Promise<LaunchedBrowser<Native>> {
  const { signal = new AbortController().signal, ...options } = settings;
  return run(
    Effect.gen(function* () {
      yield* Effect.try({ try: () => signal.throwIfAborted(), catch: (error) => error });
      const browser = yield* attempt(() => driver.launch(options, { signal }));
      // A driver that finished before it noticed the abort must not leave its browser behind.
      if (signal.aborted) {
        yield* Effect.ignore(attempt(() => browser.close()));
        return yield* Effect.fail(signal.reason);
      }
      return {
        bodyCapabilities: driver.bodyCapabilities,
        page: (pageOptions: PageOptions) => openPage(browser, pageOptions),
        close: () => browser.close(),
        [Symbol.asyncDispose]: () => browser.close(),
      };
    }),
  );
}

interface Started<Native> {
  readonly launched: LaunchedBrowser<Native>;
  readonly native: WebBrowser<Native>;
}

async function start<Native>(
  driver: WebDriver<Native>,
  settings: LaunchSettings,
): Promise<Started<Native>> {
  const made: WebBrowser<Native>[] = [];
  const recording: WebDriver<Native> = {
    name: driver.name,
    bodyCapabilities: driver.bodyCapabilities,
    launch: async (options, context) => {
      const browser = await driver.launch(options, context);
      made.push(browser);
      return browser;
    },
  };
  const launched = await launch(recording, settings);
  const [native] = made;
  if (!native) throw new Error('The browser driver launched no browser');
  return { launched, native };
}

/** The port has no disconnect event: a browser that cannot open a blank context is gone. */
function gone(browser: WebBrowser) {
  const probe = Effect.acquireUseRelease(
    attempt(() => browser.newContext()),
    () => Effect.void,
    (context) => Effect.ignore(attempt(() => context.close())),
  );
  return Effect.map(Effect.result(probe), Result.isFailure);
}

/** One browser, started on first use, and started again after it turns out to be gone. */
export function sharedBrowser<Native>(driver: WebDriver<Native>, settings: LaunchSettings) {
  let current: Promise<Started<Native>> | undefined;
  const forget = (started: Promise<Started<Native>>) => {
    if (current === started) current = undefined;
  };
  const ready = () => {
    if (current) return current;
    const next = start(driver, settings);
    current = next;
    next.catch(() => forget(next));
    return next;
  };
  const page = (options: PageOptions) =>
    Effect.gen(function* () {
      const pending = ready();
      const { launched, native } = yield* attempt(() => pending);
      const opened = yield* Effect.result(attempt(() => launched.page(options)));
      if (Result.isSuccess(opened)) return opened.success;
      if (!(yield* gone(native))) return yield* Effect.fail(opened.failure);
      forget(pending);
      yield* Effect.ignore(attempt(() => launched.close()));
      return yield* Effect.fail(
        new Error(
          `The browser of driver "${driver.name}" has closed or crashed. The next open() starts a new one.`,
          { cause: opened.failure },
        ),
      );
    });
  const close = () =>
    Effect.gen(function* () {
      if (!current) return;
      const pending = current;
      const started = yield* Effect.result(attempt(() => pending));
      // A launch that failed left nothing to close.
      if (Result.isSuccess(started)) yield* attempt(() => started.success.launched.close());
    });
  return {
    ready: () => ready().then(() => undefined),
    page: (options: PageOptions) => run(page(options)),
    close: () => run(close()),
  };
}
