import { Effect, Result } from 'effect';
import { attempt } from '../driver';
import type { Model, ModelPage } from './model-artifact';
import type { ObservedPage } from './page';

/** One page of the model, with the address its parameters give it. */
export interface Destination {
  readonly id: string;
  readonly page: ModelPage;
  readonly url: URL;
}

const sliceMs = 1000;

function segment(name: string, value: unknown): string {
  if (typeof value !== 'string' || value === '' || value === '.' || value === '..')
    throw new TypeError(`Route parameter "${name}" needs a non-empty string`);
  return encodeURIComponent(value);
}

function routePath(id: string, page: ModelPage, params: Readonly<Record<string, unknown>>): string {
  const names = page.route?.parameters ?? [];
  const extra = Object.keys(params).filter((name) => !names.includes(name));
  if (extra.length) throw new TypeError(`Web page "${id}" has no parameter ${extra.join(', ')}`);
  if (!page.route) return page.path;
  return page.route.pattern
    .split('/')
    .map((part) => (part.startsWith(':') ? segment(part.slice(1), params[part.slice(1)]) : part))
    .join('/');
}

export interface DestinationRequest {
  readonly id: string;
  readonly baseUrl: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export function destination(model: Model, request: DestinationRequest): Destination {
  const { id, baseUrl, params } = request;
  const page = Object.hasOwn(model, id) ? model[id] : undefined;
  if (!page) throw new Error(`Unknown web page: ${id}`);
  return { id, page, url: new URL(routePath(id, page, params), baseUrl) };
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

const segments = (url: URL) =>
  JSON.stringify(
    url.pathname
      .replace(/(.)\/$/, '$1')
      .split('/')
      .map(decode),
  );

/** Origin, path and, when the model declares one, the query. */
export function atUrl(current: string, target: URL): boolean {
  const url = new URL(current);
  return (
    url.origin === target.origin &&
    segments(url) === segments(target) &&
    (target.search === '' || url.search === target.search)
  );
}

const shape = (page: ModelPage) => (page.route?.pattern ?? page.path).replace(/:[^/]+/g, ':');

/** Refuses a recognition that two pages of the model would both pass. */
export function assertProvable(model: Model, target: Destination): void {
  if (target.page.marker !== undefined) return;
  const twin = Object.entries(model).find(
    ([id, page]) =>
      id !== target.id &&
      (shape(page) === shape(target.page) ||
        (!page.route?.parameters.length && atUrl(target.url.href, new URL(page.path, target.url)))),
  );
  if (twin)
    throw new Error(
      `Web page "${target.id}" cannot be told apart from "${twin[0]}"; declare a marker for it`,
    );
}

/** Resolves once the marker of the page, when it declares one, is on the tab and unique. */
export function marked(tab: ObservedPage, target: Destination, timeoutMs: number) {
  const { marker, elements } = target.page;
  if (marker === undefined) return Effect.void;
  const element = Object.hasOwn(elements, marker) ? elements[marker] : undefined;
  if (!element) return Effect.fail(new Error(`Unknown marker ${marker} on ${target.id}`));
  return attempt(() => tab.locate(element.locator).waitFor({ timeoutMs }));
}

/** The time budget of one call, and when it began. */
export interface Budget {
  readonly timeoutMs: number;
  readonly started: number;
}

/** Waits for the tab to show the destination. It never navigates. */
export function recognize(tab: ObservedPage, target: Destination, budget: Budget) {
  const { timeoutMs, started } = budget;
  let last: unknown;
  const sample = Effect.gen(function* () {
    if (!atUrl(tab.url(), target.url)) return false;
    const found = yield* Effect.result(marked(tab, target, Math.min(timeoutMs, sliceMs)));
    if (Result.isFailure(found)) last = found.failure;
    return Result.isSuccess(found);
  });
  const wait = Effect.gen(function* () {
    while (!(yield* sample)) yield* Effect.sleep(50);
  });
  return wait.pipe(
    Effect.timeoutOrElse({
      duration: Math.max(0, timeoutMs - (Date.now() - started)),
      orElse: () =>
        Effect.fail(
          new Error(
            `The tab did not reach web page "${target.id}" within ${timeoutMs}ms; it is at ${new URL(tab.url()).pathname}`,
            { cause: last },
          ),
        ),
    }),
  );
}
