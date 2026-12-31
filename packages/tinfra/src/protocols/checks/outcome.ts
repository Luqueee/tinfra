/** The transport failures an adapter can tell apart. */
export type TransportCode = 'timeout' | 'connection_refused' | 'connection_lost' | 'dns';

/**
 * How one call ended, in terms no protocol owns. The kind also says who ended it: the other side
 * answered (`accepted`, `refused`, `crashed`), the call's own deadline or connection did
 * (`transport`), or the caller's signal did (`cancelled`, which is no result at all).
 */
export type Outcome = {
  /** What it got, made of names and codes only, never of a body, a header or a status text. */
  readonly label: string;
} & (
  | { readonly kind: 'accepted' }
  | { readonly kind: 'refused' }
  /** `failedDependency`: the answer blames something behind it, so a fault there may excuse it. */
  | { readonly kind: 'crashed'; readonly failedDependency: boolean }
  | { readonly kind: 'transport'; readonly code: TransportCode }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'unclassified' }
);

/**
 * What an adapter puts on a result or an error that it creates, so that the checks read it without
 * knowing the protocol. A value without it is read as it is: a Fetch `Response`, alone or as
 * `response`, by its status.
 */
export interface Classified {
  readonly '~outcome': Outcome;
}

/** The error an adapter throws when there was no response. */
export type TransportError = Error &
  Classified & {
    readonly code: TransportCode;
    readonly cause: unknown;
    /** What the adapter observed, not a claim about whether a write took effect. */
    readonly phase?: 'dns' | 'connect' | 'before_response';
  };
