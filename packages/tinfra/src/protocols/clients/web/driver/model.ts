import type { ExchangeCapture, RawWebEvent } from '../observation';

/**
 * How an element is found. Prefer them in this order: role and accessible name, label, test
 * identifier, text. Raw CSS and positional selectors are deliberately not part of the port.
 */
export type Locator =
  | {
      readonly by: 'role';
      readonly role: string;
      readonly name?: string;
      readonly exact?: boolean;
    }
  | { readonly by: 'label'; readonly label: string }
  | { readonly by: 'testId'; readonly id: string }
  | { readonly by: 'text'; readonly text: string };

/** Bounds how long an action waits for its element. */
export interface ElementOptions {
  readonly timeoutMs?: number;
}

/** One element, found when an action runs, not when the locator is made. */
export interface WebElement {
  click(options?: ElementOptions): Promise<void>;
  fill(value: string, options?: ElementOptions): Promise<void>;
  text(options?: ElementOptions): Promise<string>;
  /** Resolves when the element is on the page. */
  waitFor(options?: ElementOptions): Promise<void>;
}
/** Bounded raw facts from one page. URLs and names may contain sensitive data. */
export interface WebPageFacts {
  /** Conservatively identified roles and names; unsupported semantics are omitted. */
  readonly elements: readonly {
    readonly role: string;
    readonly name: string;
    /** Set when the node is a text input or a textarea, editable or not. */
    readonly control?: 'textInput';
  }[];
  /** Test identifiers with their associated semantic fact, when one was available. */
  readonly testIds?: readonly {
    readonly id: string;
    readonly role?: string;
    readonly name?: string;
    readonly control?: 'textInput';
  }[];
  /** At least one observed candidate matched multiple elements in the executable locator scope. */
  readonly ambiguous?: boolean;
  /** Anchor destinations as resolved by the browser, including any query or fragment. */
  readonly links: readonly string[];
  /** Whether more supported elements were observed than the requested bound. */
  readonly elementsTruncated: boolean;
  /** Whether more anchor destinations were observed than the requested bound. */
  readonly linksTruncated: boolean;
}

/** Positive safe-integer per-page enumeration limits. */
export interface WebPageFactLimits {
  /** Maximum semantic elements returned. */
  readonly elements: number;
  /** Maximum anchor destinations returned. */
  readonly links: number;
}

/** One page of a context. */
export interface WebPage<Native = unknown> {
  /** The driver's own page object, for what the port does not offer. */
  readonly native: Native;
  /** @param url - Absolute. */
  goto(url: string, options?: { readonly signal?: AbortSignal }): Promise<void>;
  locate(locator: Locator): WebElement;
  /**
   * Enumerates a conservative semantic subset and anchor links without interacting with controls.
   *
   * @param limits - Positive per-page bounds.
   * @param options - An optional signal that interrupts enumeration.
   * @returns Raw facts and truncation flags, not a complete accessibility tree.
   * @throws If limits are invalid, enumeration fails, or the signal is aborted.
   */
  enumerate(
    limits: WebPageFactLimits,
    options?: { readonly signal?: AbortSignal },
  ): Promise<WebPageFacts>;
  url(): string;
  /** Passive capture of this page's exchanges. Absent: this driver cannot observe them. */
  readonly exchanges?: ExchangeCapture;
}

/** Whether the driver can collect each body direction within a strict bound. */
export interface BodyCapabilities {
  readonly request: boolean;
  readonly response: boolean;
}

/** Body collection requested for a context; omitted means no bodies are collected. */
export interface WebContextOptions {
  readonly bodies?: { readonly maxBytes: number };
}

/**
 * An isolated browser session: cookies, storage and observed events belong to it alone.
 *
 * Closing it closes its pages and ends `events`, after delivering what was already observed.
 */
export interface WebContext<Native = unknown> extends AsyncDisposable {
  /** Events from the moment the context exists, even if nobody iterates yet. */
  readonly events: AsyncIterable<RawWebEvent>;
  newPage(): Promise<WebPage<Native>>;
  /** Idempotent. */
  close(): Promise<void>;
}

export interface WebBrowser<Native = unknown> extends AsyncDisposable {
  readonly bodyCapabilities: BodyCapabilities;
  newContext(options?: WebContextOptions): Promise<WebContext<Native>>;
  /** Idempotent; also closes every context left open. */
  close(): Promise<void>;
}

/** What a driver may be asked to launch; it rejects what it does not support. */
export interface LaunchOptions {
  readonly browser?: 'chromium' | 'firefox' | 'webkit';
  readonly headless?: boolean;
}

/** A browser technology, as a value: Tinfra never imports one. */
export interface WebDriver<Native = unknown> {
  readonly name: string;
  readonly bodyCapabilities: BodyCapabilities;
  /**
   * Starts a browser.
   *
   * @throws When `signal` aborts, with nothing left running.
   */
  launch(
    options: LaunchOptions,
    context: { readonly signal: AbortSignal },
  ): Promise<WebBrowser<Native>>;
}
