import { Effect, Result } from 'effect';
import { attempt, cancellable, run } from '../driver';
import type { ElementOptions, Locator, WebElement } from '../driver';
import type { Model, ModelElement } from './model-artifact';
import type { ObservedPage } from './page';
import { assertProvable, atUrl, destination, marked, recognize } from './recognize';
import type { Destination } from './recognize';
import type { WebNavigation, WebWait } from './types';

const defaultTimeoutMs = 30_000;
const sliceMs = 1000;

/** One tab of a test. `generation` grows with every modeled navigation, so old views are stale. */
export interface Tab {
  readonly page: ObservedPage;
  readonly model: Model;
  readonly baseUrl: string;
  /** Aborts when the test ends. */
  readonly signal: AbortSignal;
  generation: number;
}

interface Shown {
  readonly tab: Tab;
  readonly target: Destination;
  readonly generation: number;
}

function current({ tab, target, generation }: Shown) {
  return Effect.gen(function* () {
    const stale = (cause?: unknown) =>
      new Error(
        `This view of "${target.id}" is stale: the tab moved on to ${new URL(tab.page.url()).pathname}. Use the view that at() or goto() returns.`,
        { cause },
      );
    if (tab.generation !== generation || !atUrl(tab.page.url(), target.url))
      return yield* Effect.fail(stale());
    return yield* marked(tab.page, target, sliceMs).pipe(Effect.mapError(stale));
  });
}

function act<A>(shown: Shown, action: () => Promise<A>): Promise<A> {
  const program = Effect.andThen(
    current(shown),
    Effect.suspend(() => attempt(action)),
  );
  return run(cancellable(program, shown.tab.signal));
}

async function reached(element: WebElement, text: string | undefined, options: ElementOptions) {
  if (text !== undefined) return (await element.text(options)).trim() === text.trim();
  await element.waitFor(options);
  return true;
}

function waitControl(shown: Shown, element: WebElement, options: WebWait): Promise<void> {
  const { text, timeoutMs = defaultTimeoutMs, signal } = options;
  let last: unknown;
  const slice = { timeoutMs: Math.min(timeoutMs, sliceMs) };
  const wait = Effect.gen(function* () {
    while (true) {
      yield* current(shown);
      const sample = yield* Effect.result(attempt(() => reached(element, text, slice)));
      if (Result.isSuccess(sample) && sample.success) return;
      if (Result.isFailure(sample)) last = sample.failure;
      yield* Effect.sleep(50);
    }
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () =>
        Effect.fail(
          new Error(
            `The control did not ${text === undefined ? 'appear' : 'show the expected text'} within ${timeoutMs}ms`,
            { cause: last },
          ),
        ),
    }),
  );
  const own = cancellable(wait, shown.tab.signal);
  return run(signal ? cancellable(own, signal) : own);
}

function control(shown: Shown, definition: ModelElement) {
  const element = () => shown.tab.page.locate(definition.locator);
  const { locator } = definition;
  const clickable = locator.by === 'role' && ['button', 'link'].includes(locator.role);
  return {
    text: () => act(shown, () => element().text()),
    waitFor: (options: WebWait = {}) => waitControl(shown, element(), options),
    ...(definition.control === 'textInput'
      ? { fill: (value: string) => act(shown, () => element().fill(value)) }
      : {}),
    ...(clickable ? { click: () => act(shown, () => element().click()) } : {}),
  };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

/** What a caller passes after the page name: its parameters, when it has them, and options. */
function split(tab: Tab, id: string, args: readonly unknown[]) {
  const takesParams = Boolean(tab.model[id]?.route?.parameters.length);
  const [first, second] = args;
  const given = takesParams ? first : {};
  return {
    params: isRecord(given) ? given : undefined,
    options: ((takesParams ? second : first) ?? {}) as WebNavigation,
  };
}

function view(shown: Shown) {
  const { tab, target } = shown;
  const ui = Object.fromEntries(
    Object.entries(target.page.elements).map(([id, element]) => [id, control(shown, element)]),
  );
  return {
    native: tab.page.native,
    requests: tab.page.requests,
    observe: tab.page.observe,
    ui: Object.freeze(ui),
    locate: (locator: Locator) => tab.page.locate(locator),
    url: () => tab.page.url(),
    goto: (id: string, ...args: unknown[]) => show(tab, { id, args, navigate: true }),
    at: (id: string, ...args: unknown[]) => show(tab, { id, args, navigate: false }),
    close: () => tab.page.close(),
    [Symbol.asyncDispose]: () => tab.page.close(),
  };
}

export interface Step {
  readonly id: string;
  readonly args: readonly unknown[];
  readonly navigate: boolean;
}

/** Navigates when asked to, waits for the page to be the one named, and returns its view. */
export function show(tab: Tab, step: Step): Promise<object> {
  const program = Effect.gen(function* () {
    const { params, options } = split(tab, step.id, step.args);
    const target = yield* Effect.try({
      try: () =>
        destination(tab.model, { id: step.id, baseUrl: tab.baseUrl, params: params ?? {} }),
      catch: (error) => error,
    });
    const { timeoutMs = defaultTimeoutMs, signal } = options;
    // Navigating and recognizing share the one budget of the call.
    const started = Date.now();
    const reach = Effect.gen(function* () {
      if (step.navigate) {
        tab.generation += 1;
        const bound = AbortSignal.any([
          tab.signal,
          AbortSignal.timeout(timeoutMs),
          ...(signal ? [signal] : []),
        ]);
        yield* attempt(() => tab.page.goto(target.url.href, { signal: bound }));
      } else {
        yield* Effect.try({
          try: () => assertProvable(tab.model, target),
          catch: (error) => error,
        });
      }
      yield* recognize(tab.page, target, { timeoutMs, started });
    });
    const own = cancellable(reach, tab.signal);
    yield* signal ? cancellable(own, signal) : own;
    return view({ tab, target, generation: (tab.generation += 1) });
  });
  return run(program);
}
