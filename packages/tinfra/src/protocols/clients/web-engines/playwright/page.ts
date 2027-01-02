import { Effect } from 'effect';
import type { Locator as PlaywrightLocator, Page } from 'playwright-core';
import {
  attempt,
  InconclusiveDiscovery,
  pageEnumeration,
  registerObservationNavigation,
  run,
  semanticFacts,
} from '../../web/driver';
import type { Locator, WebElement, WebPage, WebPageFacts } from '../../web/driver';
import { execute } from '../lifecycle';
import { semanticSession } from '../shared/chromium-semantic';
import { pageExchanges } from './event';

const roles: readonly Parameters<Page['getByRole']>[0][] = [
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'marquee',
  'math',
  'meter',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
];
const options = (timeoutMs?: number) => (timeoutMs === undefined ? {} : { timeout: timeoutMs });

function element(page: Page, locator: Locator): WebElement {
  let target: PlaywrightLocator;
  switch (locator.by) {
    case 'role': {
      const role = roles.find((candidate) => candidate === locator.role);
      if (!role) throw new Error(`Unsupported accessible role: ${locator.role}`);
      target = page.getByRole(role, {
        ...(locator.name === undefined ? {} : { name: locator.name }),
        ...(locator.exact === undefined ? {} : { exact: locator.exact }),
      });
      break;
    }
    case 'label':
      target = page.getByLabel(locator.label);
      break;
    case 'testId':
      target = page.getByTestId(locator.id);
      break;
    case 'text':
      target = page.getByText(locator.text);
      break;
  }
  return {
    click: (o) => run(attempt(() => target.click(options(o?.timeoutMs)))),
    fill: (value, o) => run(attempt(() => target.fill(value, options(o?.timeoutMs)))),
    text: (o) => run(attempt(() => target.innerText(options(o?.timeoutMs)))),
    waitFor: (o) =>
      run(attempt(() => target.waitFor({ state: 'attached', ...options(o?.timeoutMs) }))),
  };
}

function enumerate(page: Page, limits: Parameters<WebPage['enumerate']>[0]) {
  return Effect.scoped(
    Effect.gen(function* () {
      const engine = page.context().browser()?.browserType().name() ?? 'unknown';
      if (engine !== 'chromium')
        return yield* Effect.fail(
          new InconclusiveDiscovery(
            `Bounded discovery is unsupported for browser engine ${engine}.`,
          ),
        );
      if (page.frames().length !== 1)
        return yield* Effect.fail(
          new InconclusiveDiscovery('Discovery cannot establish uniqueness across frames.'),
        );
      const links = yield* attempt(() =>
        page.evaluate<Pick<WebPageFacts, 'links' | 'linksTruncated'>>(pageEnumeration(limits)),
      );
      const session = yield* Effect.acquireRelease(
        attempt(() => page.context().newCDPSession(page)),
        (value) => Effect.ignore(attempt(() => value.detach())),
      );
      const semantics = yield* semanticFacts(
        semanticSession(session, limits.elements),
        limits.elements,
        ({ role, name }) => {
          const supported = roles.find((candidate) => candidate === role);
          return supported
            ? page.getByRole(supported, { name, exact: true }).count()
            : Promise.resolve(0);
        },
      );
      if (page.frames().length !== 1)
        return yield* Effect.fail(
          new InconclusiveDiscovery('Discovery cannot establish uniqueness across frames.'),
        );
      return { ...links, ...semantics };
    }),
  );
}

export function wrapPage(page: Page): WebPage<Page> {
  const goto = (url: string, navigation?: { readonly signal?: AbortSignal }, observe = false) =>
    execute(
      attempt(() => page.goto(url, observe ? { waitUntil: 'domcontentloaded' } : undefined)).pipe(
        Effect.asVoid,
        Effect.onInterrupt(() => Effect.ignore(attempt(() => page.close()))),
      ),
      navigation?.signal,
    );
  return registerObservationNavigation(
    {
      native: page,
      goto,
      locate: (locator) => element(page, locator),
      enumerate: (limits, enumeration) =>
        execute(
          enumerate(page, limits).pipe(
            Effect.mapError((error) =>
              error instanceof InconclusiveDiscovery
                ? error
                : new InconclusiveDiscovery('Native browser semantics could not be established.'),
            ),
            Effect.onInterrupt(() => Effect.ignore(attempt(() => page.close()))),
          ),
          enumeration?.signal,
        ),
      url: () => page.url(),
      exchanges: pageExchanges(page),
    },
    (url, navigation) => goto(url, navigation, true),
  );
}
