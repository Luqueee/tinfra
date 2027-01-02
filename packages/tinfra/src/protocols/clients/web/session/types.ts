import type { Locator, WebElement } from '../driver';
import type { BrowserObserver } from '../exchange';
import type { RequestLog } from '../observation';
import type { ObservedPage } from './page';

/** Bounds one navigation or recognition. */
export interface WebNavigation {
  /** Defaults to 30000. */
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

/** Bounds one wait for a control. */
export interface WebWait extends WebNavigation {
  /** The wait ends when the control's text, without surrounding space, equals this. */
  readonly text?: string;
}

/** The part of a generated web model that its types are made from. */
export type WebShape = Readonly<
  Record<
    string,
    {
      readonly elements: Readonly<Record<string, object>>;
      readonly route?: { readonly parameters: readonly string[] };
    }
  >
>;

/** What a control of a page can do: only what its declared or observed facts justify. */
export type WebControl<Element> = {
  text(): Promise<string>;
  waitFor(options?: WebWait): Promise<void>;
} & (Element extends { readonly control: 'textInput' }
  ? { fill(value: string): Promise<void> }
  : {}) &
  (Element extends {
    readonly locator: { readonly by: 'role'; readonly role: 'button' | 'link' };
  }
    ? { click(): Promise<void> }
    : {});

type WebArgs<Page> = Page extends {
  readonly route: { readonly parameters: readonly [string, ...string[]] };
}
  ? [
      params: { readonly [K in Page['route']['parameters'][number]]: string },
      options?: WebNavigation,
    ]
  : [options?: WebNavigation];

// Distributes over the names, so a name typed as a union needs arguments that suit each page.
type PageArgs<Model extends WebShape, P = keyof Model & string> = P extends keyof Model & string
  ? [page: P, ...args: WebArgs<Model[P]>]
  : never;

export type WebNavigate<Native, Model extends WebShape> = <P extends keyof Model & string>(
  ...args: PageArgs<Model> & [page: P, ...unknown[]]
) => Promise<WebView<Native, Model, P>>;

/** One modeled page in one tab. It refuses to act once the tab has moved on. */
export interface WebView<Native, Model extends WebShape, P extends keyof Model & string>
  extends AsyncDisposable, BrowserObserver {
  /** The driver's own page object. */
  readonly native: Native;
  readonly requests: RequestLog;
  readonly ui: {
    readonly [K in keyof Model[P]['elements']]: WebControl<Model[P]['elements'][K]>;
  };
  locate(locator: Locator): WebElement;
  url(): string;
  /** Navigates this tab, keeping its session. */
  readonly goto: WebNavigate<Native, Model>;
  /** Waits for this tab to show a page, without navigating. */
  readonly at: WebNavigate<Native, Model>;
  /** Closes the tab's context. Idempotent. */
  close(): Promise<void>;
}

/** The web client of a test. Every `open` is a new browser context: an independent user. */
export interface WebClient<Native = unknown, Model extends WebShape = {}> extends AsyncDisposable {
  // First, so that an editor offers the names of the pages.
  open<P extends keyof Model & string>(
    ...args: PageArgs<Model> & [page: P, ...unknown[]]
  ): Promise<WebView<Native, Model, P>>;
  /** Opens the root of the site, with no model. */
  open(options?: WebNavigation): Promise<ObservedPage<Native>>;
}
