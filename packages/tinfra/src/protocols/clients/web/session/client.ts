import { Effect } from 'effect';
import type { EndpointClientFactory } from '../../../../runtime/environment/clients';
import { attempt, cancellable, run } from '../driver';
import type { LaunchOptions, WebDriver } from '../driver';
import { launch } from './launch';
import type { LaunchedBrowser } from './launch';
import { loadModel } from './model-artifact';
import type { Model, ModelLocation } from './model-artifact';
import type { ObservedPage } from './page';
import type { WebClient, WebNavigation } from './types';
import { show } from './view';

export interface WebBindOptions<TEndpoint extends string = string> {
  /** The `http` endpoint of the bound resource; `url` when omitted. */
  readonly endpoint?: TEndpoint;
  readonly launch?: LaunchOptions;
}

/** A promise made on first use and kept; a failed one is forgotten. */
function once<A>(make: () => Promise<A>) {
  let made: Promise<A> | undefined;
  return {
    get: () =>
      (made ??= make().catch((error: unknown) => {
        made = undefined;
        throw error;
      })),
    made: () => made,
  };
}

/** What the clients of one binding share: one browser and one model, both made on first use. */
interface Site<Native> {
  readonly baseUrl: string;
  readonly browser: () => Promise<LaunchedBrowser<Native>>;
  readonly model: () => Promise<Model>;
  readonly close: () => Promise<void>;
}

interface SiteRequest<Native> {
  readonly driver: WebDriver<Native>;
  readonly launch: LaunchOptions | undefined;
  readonly baseUrl: string;
  readonly signal: AbortSignal;
  readonly location: ModelLocation;
}

function site<Native>(request: SiteRequest<Native>): Site<Native> {
  const { driver, signal } = request;
  const browser = once(() => launch(driver, { ...request.launch, signal }));
  const model = once(() => loadModel(request.location));
  return {
    baseUrl: request.baseUrl,
    browser: browser.get,
    model: model.get,
    close: async () => {
      const launched = browser.made();
      // A launch that failed left nothing to close.
      if (launched) await (await launched.catch(() => undefined))?.close();
    },
  };
}

interface Opening<Native> {
  readonly site: Site<Native>;
  readonly signal: AbortSignal;
  readonly pages: Set<ObservedPage<Native>>;
}

/** A new context and tab, closed again unless `use` succeeds. */
function opened<Native, A>(
  client: Opening<Native>,
  options: WebNavigation,
  use: (page: ObservedPage<Native>) => Promise<A>,
): Promise<A> {
  const signal = options.signal
    ? AbortSignal.any([client.signal, options.signal])
    : client.signal;
  const program = Effect.gen(function* () {
    const browser = yield* cancellable(attempt(client.site.browser), signal);
    // Not interrupted: a page that arrives after an abort must still be closed.
    const page = yield* Effect.uninterruptible(
      attempt(() => browser.page({ baseUrl: client.site.baseUrl })),
    );
    client.pages.add(page);
    return yield* Effect.gen(function* () {
      yield* Effect.try({ try: () => signal.throwIfAborted(), catch: (error) => error });
      return yield* cancellable(
        attempt(() => use(page)),
        signal,
      );
    }).pipe(Effect.onError(() => Effect.ignore(attempt(() => page.close()))));
  });
  return run(program);
}

function openRoot<Native>(client: Opening<Native>, options: WebNavigation) {
  const signal = AbortSignal.any([
    client.signal,
    AbortSignal.timeout(options.timeoutMs ?? 30_000),
    ...(options.signal ? [options.signal] : []),
  ]);
  return opened(client, options, async (page) => {
    await page.goto('/', { signal });
    return page;
  });
}

/** What follows the page name is its parameters, when it has them, and then the options. */
function optionsOf(model: Model, id: string, args: readonly unknown[]): WebNavigation {
  const options = model[id]?.route?.parameters.length ? args[1] : args[0];
  return (options ?? {}) as WebNavigation;
}

async function openPage<Native>(client: Opening<Native>, id: string, args: readonly unknown[]) {
  const model = await client.site.model();
  return opened(client, optionsOf(model, id, args), (page) => {
    const tab = { page, model, baseUrl: client.site.baseUrl, signal: client.signal, generation: 0 };
    return show(tab, { id, args, navigate: true });
  });
}

async function closeAll(pages: Set<ObservedPage<unknown>>): Promise<void> {
  const closed = await Promise.allSettled([...pages].map((page) => page.close()));
  pages.clear();
  const failed = closed.flatMap((result) =>
    result.status === 'rejected' ? [result.reason as unknown] : [],
  );
  if (failed.length) throw new AggregateError(failed, 'Could not close every web page');
}

function client<Native>(
  shared: Site<Native>,
  signal: AbortSignal,
  release?: () => Promise<void>,
): WebClient<Native> {
  const own: Opening<Native> = { site: shared, signal, pages: new Set() };
  const open = (first?: string | WebNavigation, ...args: unknown[]) =>
    typeof first === 'string' ? openPage(own, first, args) : openRoot(own, first ?? {});
  return {
    // The model's types come from the generated project view, not from this value.
    open: open as WebClient<Native>['open'],
    [Symbol.asyncDispose]: async () => {
      try {
        await closeAll(own.pages);
      } finally {
        await release?.();
      }
    },
  };
}

/**
 * The managed web client of a binding. The browser starts on the first `open` and is shared by the
 * tests of one worker; each `open` has a context of its own, and a test's contexts close with it.
 *
 * @param driver - A browser engine, for example `playwright()`.
 * @param options - Which endpoint to open and how to launch.
 * @example
 * ```ts
 * tinfra.bind('site', site, { client: web.bind(playwright()) });
 * ```
 */
export function bind<Native, const TEndpoint extends string = never>(
  driver: WebDriver<Native>,
  options: WebBindOptions<TEndpoint> = {},
) {
  const { endpoint: name, launch: launchOptions } = options;
  const sites = new WeakMap<object, Site<Native>>();
  const create = async (
    outputs: Readonly<Record<string, string>>,
    context: ModelLocation & { readonly signal: AbortSignal },
  ): Promise<WebClient<Native>> => {
    const baseUrl = outputs[name ?? 'url'];
    if (baseUrl === undefined) throw new TypeError(`The web client needs the output "${name ?? 'url'}"`);
    const { signal, binding, outputRoot, outputProject } = context;
    const location = { binding, outputRoot, ...(outputProject ? { outputProject } : {}) };
    const shared = site({ driver, launch: launchOptions, baseUrl, signal, location });
    const handle = client(shared, signal, shared.close);
    sites.set(handle, shared);
    return handle;
  };
  /** The client of one test: the same browser, its own contexts. */
  const scoped = (handle: WebClient<Native>, context: { readonly signal: AbortSignal }) => {
    const shared = sites.get(handle);
    if (!shared) throw new TypeError('Not a client of this web binding');
    return client(shared, context.signal);
  };
  const endpoint: EndpointClientFactory<unknown, 'http', NoInfer<TEndpoint>>['endpoint'] = {
    protocol: 'http',
    ...(name === undefined ? {} : { name }),
  };
  return Object.assign(create, { endpoint, scoped });
}
