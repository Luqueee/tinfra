import { Effect } from 'effect';
import type { RawWebEvent } from '../observation';
import { attempt, run } from './effect';
import { leakCheck, lifecycleChecks, withBrowser, withContext } from './lifecycle-checks';
import { exchangeChecks } from './exchange-checks';
import type { WebConformanceCheck, WebConformanceFixture } from './lifecycle-checks';
import type { WebContext, WebDriver, WebElement, WebPage } from './model';

export type { WebConformanceCheck, WebConformanceFixture } from './lifecycle-checks';

async function collect(context: WebContext): Promise<readonly RawWebEvent[]> {
  const seen: RawWebEvent[] = [];
  for await (const event of context.events) seen.push(event);
  return seen;
}

function waitForResult(result: WebElement, timeoutMs: number): Promise<void> {
  return run(
    Effect.gen(function* () {
      yield* attempt(() => result.waitFor({ timeoutMs }));
      while ((yield* attempt(() => result.text({ timeoutMs }))) !== 'Tinfra') {
        yield* Effect.sleep(50);
      }
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.fail(new Error('locator action did not update the page')),
      }),
    ),
  );
}

function waitForEvents(
  events: RawWebEvent[],
  failure: () => { error: unknown } | undefined,
  timeoutMs: number,
): Promise<void> {
  return run(
    Effect.gen(function* () {
      while (true) {
        const failed = failure();
        if (failed) yield* Effect.fail(failed.error);
        const request = events.find(
          (event) => event.kind === 'request' && new URL(event.url).pathname === '/api/conformance',
        );
        if (
          request?.kind === 'request' &&
          events.some((event) => event.kind === 'response' && event.id === request.id)
        )
          return;
        yield* Effect.sleep(50);
      }
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.fail(new Error('fixture request and response not observed in time')),
      }),
    ),
  );
}

async function exerciseFixture(
  context: WebContext,
  fixture: WebConformanceFixture,
  timeoutMs: number,
): Promise<void> {
  const events: RawWebEvent[] = [];
  let failure: { error: unknown } | undefined;
  const collected = (async () => {
    for await (const event of context.events) events.push(event);
  })().catch((error: unknown) => {
    failure = { error };
  });
  const page = await context.newPage();
  await page.goto(fixture.url);
  if (page.url() !== new URL(fixture.url).href) throw new Error('navigation URL differs');
  await page.locate({ by: 'text', text: 'Ready' }).waitFor();
  await page.locate({ by: 'label', label: 'Name' }).fill('Tinfra');
  await page.locate({ by: 'role', role: 'button', name: 'Send request', exact: true }).click();
  const result = page.locate({ by: 'testId', id: 'result' });
  await waitForResult(result, timeoutMs);
  await waitForEvents(events, () => failure, timeoutMs);
  await context.close();
  await collected;
  if (failure) throw failure.error;
  const request = events.find(
    (event) => event.kind === 'request' && new URL(event.url).pathname === '/api/conformance',
  );
  if (!request || request.kind !== 'request') throw new Error('fixture request not observed');
  if (
    !events.some(
      (event) => event.kind === 'response' && event.id === request.id && event.status === 200,
    )
  )
    throw new Error('fixture response not correlated');
}

/** Exercises only the portable page and context interfaces. */
function fixtureChecks(
  driver: WebDriver,
  fixture: WebConformanceFixture,
  timeoutMs: number,
): readonly WebConformanceCheck[] {
  const rule = 'navigates, resolves semantic locators and observes correlated requests';
  return [
    {
      name: rule,
      run: () =>
        run(
          withBrowser(driver, (browser) =>
            withContext(browser, (context) =>
              attempt(() => exerciseFixture(context, fixture, timeoutMs)).pipe(
                Effect.mapError((cause) => new Error(rule, { cause })),
              ),
            ),
          ),
        ),
    },
  ];
}

/** Only the context whose page made a request may observe it. */
function isolationCheck(
  driver: WebDriver,
  exercise: (page: WebPage) => Promise<void>,
  timeoutMs: number,
): WebConformanceCheck {
  return {
    name: 'keeps the events of one context out of another',
    run: () =>
      run(
        withBrowser(driver, (browser) =>
          withContext(browser, (active) =>
            withContext(browser, (idle) =>
              Effect.gen(function* () {
                const activeSeen = collect(active);
                const idleSeen = collect(idle);
                const page = yield* attempt(() => active.newPage());
                yield* attempt(() => exercise(page));
                yield* attempt(() => active.close());
                yield* attempt(() => idle.close());
                const [mine, theirs] = yield* attempt(() =>
                  Promise.all([activeSeen, idleSeen]),
                ).pipe(
                  Effect.timeoutOrElse({
                    duration: timeoutMs,
                    orElse: () => Effect.fail(new Error('closing a context must end its events')),
                  }),
                );
                if (!mine.some((event) => event.kind === 'request'))
                  return yield* Effect.fail(
                    new Error('the context that made a request must observe it'),
                  );
                if (theirs.some((event) => event.kind === 'request'))
                  return yield* Effect.fail(
                    new Error('a request must not be observed by another context'),
                  );
                return undefined;
              }),
            ),
          ),
        ),
      ),
  };
}

/** Optional inputs that switch on the checks that need them; without one the check is not listed. */
export interface WebConformanceOptions {
  /** Makes the page perform one request the driver reports, for example by navigating to a fixture. */
  readonly exercise?: (page: WebPage) => Promise<void>;
  /** Enables real-page navigation, semantic locator and observation checks. */
  readonly fixture?: WebConformanceFixture;
  /** How many browsers, contexts or processes the driver still holds open. */
  readonly openResources?: () => number | Promise<number>;
  /** How long the checks wait for events to end; defaults to 5000. */
  readonly timeoutMs?: number;
}

/**
 * The checks every {@link WebDriver} must pass: idempotent close, events that end with their
 * context, launches that reject once aborted, and, when the options allow it, events that stay in
 * their context and nothing left open after an aborted launch. With a fixture, a driver whose pages
 * declare `exchanges` must also report each exchange once, collect only the declared bodies, refuse
 * one over the limit and deliver nothing once disposed.
 *
 * @param driver - The driver under test.
 * @param options - What switches on the checks that need a page or a resource count.
 * @returns Checks to run one by one from your test runner; each rejects naming the rule it broke.
 * @remarks The fixture enables real-page checks; it is optional for browser-free drivers.
 * @example
 * ```ts
 * for (const check of conformance.web(driver)) it(check.name, () => check.run());
 * ```
 */
export function runWebDriverConformance(
  driver: WebDriver,
  options: WebConformanceOptions = {},
): readonly WebConformanceCheck[] {
  const { exercise, fixture, openResources, timeoutMs = 5000 } = options;
  return [
    ...lifecycleChecks(driver, timeoutMs),
    ...(exercise
      ? [isolationCheck(driver, exercise, timeoutMs)]
      : fixture
        ? [
            isolationCheck(
              driver,
              async (page) => {
                await page.goto(fixture.url);
                await page.locate({ by: 'role', role: 'button', name: 'Send request' }).click();
                await page.locate({ by: 'testId', id: 'result' }).waitFor();
              },
              timeoutMs,
            ),
          ]
        : []),
    ...(openResources ? [leakCheck(driver, openResources)] : []),
    ...(fixture ? fixtureChecks(driver, fixture, timeoutMs) : []),
    ...(fixture ? exchangeChecks(driver, fixture, timeoutMs) : []),
  ];
}
