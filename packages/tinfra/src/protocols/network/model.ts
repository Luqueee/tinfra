import type { Input } from '../../runtime/resources';

/** Options of `network`. */
export interface NetworkOptions<Name extends string = string> {
  /**
   * The services your application calls, by name: the local address of a running one (as text, or
   * read from another resource with `ref` or `template`), or a function that plays its part.
   */
  readonly services?: Readonly<
    Record<Name, Input | ((request: Request) => Response | Promise<Response>)>
  >;
  /** Fixed ports, for an application that already has its addresses. */
  readonly ports?: Partial<Readonly<Record<NoInfer<Name>, number>>>;
  /** Where to listen. Default: `127.0.0.1`. `0.0.0.0` also lets containers and other machines in. */
  readonly host?: string;
}

/** One of the declared services. */
export type NetworkService = NonNullable<NetworkOptions['services']>[string];

/** Local addresses in front of your services, which can break the calls that go through them. */
export interface Network<Name extends string = string> extends AsyncDisposable {
  /** Give these to your application instead of the real addresses. */
  readonly url: Readonly<Record<Name, string>>;
  /** Frees the ports and interrupts an armed fault. */
  close(): Promise<void>;
}
