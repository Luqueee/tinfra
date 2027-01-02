import { Effect, Result } from 'effect';
import { attempt, run } from './effect';
import type { WebBrowser, WebContext, WebDriver } from './model';

/** One check of the conformance suite. */
export interface WebConformanceCheck {
  readonly name: string;
  /** Rejects with a message that names the rule the driver broke. */
  run(): Promise<void>;
}

/**
 * URL of a page containing a "Name" labelled input, a "Send request" button,
 * a `result` test id and "Ready" text. Clicking the button sends a GET to
 * `/api/conformance` and changes the result text to the input's value.
 *
 * A driver whose pages declare `exchanges` also needs that GET answered 200 with the body
 * `tinfra response` and, if it declares request bodies, a "Send body" button that POSTs
 * `tinfra request` there.
 */
export interface WebConformanceFixture {
  readonly url: string;
  /**
   * Holds the replies to that GET until the returned release is called. Needed by a driver whose
   * pages declare `exchanges`.
   */
  readonly hold?: () => () => void;
}

const launchTimeoutMs = 30_000;

/** Wraps what a driver threw in a message that says which rule it broke. */
function broke(rule: string) {
  return (cause: unknown) => new Error(rule, { cause });
}

/** Launches a browser, hands it over, and closes it however `use` ends. */
export function withBrowser<A>(
  driver: WebDriver,
  use: (browser: WebBrowser) => Effect.Effect<A, unknown>,
): Effect.Effect<A, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const browser = yield* Effect.acquireRelease(
        attempt(() => driver.launch({}, { signal: new AbortController().signal })),
        (opened) => Effect.ignore(attempt(() => opened.close())),
      );
      return yield* use(browser);
    }),
  );
}

/** Opens a context, hands it over, and closes it however `use` ends. */
export function withContext<A>(
  browser: WebBrowser,
  use: (context: WebContext) => Effect.Effect<A, unknown>,
): Effect.Effect<A, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const context = yield* Effect.acquireRelease(
        attempt(() => browser.newContext()),
        (opened) => Effect.ignore(attempt(() => opened.close())),
      );
      return yield* use(context);
    }),
  );
}

function closeBrowserTwice(driver: WebDriver): WebConformanceCheck {
  const rule = 'closing a browser twice must not fail';
  return {
    name: 'closes a browser twice',
    run: () =>
      run(
        withBrowser(driver, (browser) =>
          Effect.gen(function* () {
            yield* attempt(() => browser.close());
            yield* attempt(() => browser.close()).pipe(Effect.mapError(broke(rule)));
          }),
        ),
      ),
  };
}

function closeContextTwice(driver: WebDriver): WebConformanceCheck {
  const rule = 'closing a context twice must not fail';
  return {
    name: 'closes a context twice',
    run: () =>
      run(
        withBrowser(driver, (browser) =>
          withContext(browser, (context) =>
            Effect.gen(function* () {
              yield* attempt(() => context.close());
              yield* attempt(() => context.close()).pipe(Effect.mapError(broke(rule)));
            }),
          ),
        ),
      ),
  };
}

function closeEndsEvents(driver: WebDriver, timeoutMs: number): WebConformanceCheck {
  const rule = 'closing a context must end its events';
  return {
    name: 'ends the events of a closed context',
    run: () =>
      run(
        withBrowser(driver, (browser) =>
          withContext(browser, (context) =>
            Effect.gen(function* () {
              const next = context.events[Symbol.asyncIterator]().next();
              yield* attempt(() => context.close());
              const result = yield* attempt(() => next).pipe(
                Effect.timeoutOrElse({
                  duration: timeoutMs,
                  orElse: () => Effect.fail(new Error(rule)),
                }),
              );
              if (!result.done) return yield* Effect.fail(new Error(rule));
              return undefined;
            }),
          ),
        ),
      ),
  };
}

/** Launches with a signal that aborts at once or right after the call; the launch must reject. */
export function abortedLaunch(driver: WebDriver, early: boolean): Effect.Effect<void, unknown> {
  const rule = 'a launch whose signal aborted must reject';
  return Effect.gen(function* () {
    const controller = new AbortController();
    if (early) controller.abort();
    const outcome = yield* Effect.result(
      attempt(() => {
        const launching = driver.launch({}, { signal: controller.signal });
        if (!early) controller.abort();
        return launching;
      }),
    );
    if (Result.isSuccess(outcome)) {
      yield* Effect.ignore(attempt(() => outcome.success.close()));
      return yield* Effect.fail(new Error(rule));
    }
    return undefined;
  }).pipe(
    Effect.timeoutOrElse({ duration: launchTimeoutMs, orElse: () => Effect.fail(new Error(rule)) }),
  );
}

function abortChecks(driver: WebDriver): readonly WebConformanceCheck[] {
  return [
    {
      name: 'rejects a launch that is already aborted',
      run: () => run(abortedLaunch(driver, true)),
    },
    {
      name: 'rejects a launch aborted while pending',
      run: () => run(abortedLaunch(driver, false)),
    },
  ];
}

/** An aborted launch must leave as many resources open as before it. */
export function leakCheck(
  driver: WebDriver,
  count: () => number | Promise<number>,
): WebConformanceCheck {
  return {
    name: 'leaves nothing open after an aborted launch',
    run: () =>
      run(
        Effect.gen(function* () {
          const before = yield* attempt(async () => count());
          yield* abortedLaunch(driver, false);
          const after = yield* attempt(async () => count());
          if (after !== before)
            return yield* Effect.fail(
              new Error(`an aborted launch left ${after - before} resource(s) open`),
            );
          return undefined;
        }),
      ),
  };
}

/** Lifecycle rules that need no page. */
export function lifecycleChecks(
  driver: WebDriver,
  timeoutMs: number,
): readonly WebConformanceCheck[] {
  return [
    closeBrowserTwice(driver),
    closeContextTwice(driver),
    closeEndsEvents(driver, timeoutMs),
    ...abortChecks(driver),
  ];
}
