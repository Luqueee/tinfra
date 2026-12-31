import type { HttpClient } from '../../../protocols/clients/http';
import type { HttpContract } from '../../../protocols/contracts/http';
import type { DatabaseSchema, RelationalClient } from '../../databases';
import type { Resource } from '../../resources';
import type { ClientOptions, Generated, KeyedClient, KeyedClientOf } from '../clients';
import type {
  Bindings,
  BoundResource,
  ClientBinding,
  NoLocalClient,
  OutputsOf,
  ResourceBinding,
} from './bindings';
import type { BindingOptions } from './options';

/*
 * What `bind` and `with` can prove from the types. Every rule refuses only what is certain: a fact
 * that a widened type no longer carries is checked again at planning, before anything is acquired.
 */

/** Everything `bind` accepts next to a resource. */
export type BindOptions = ClientOptions & BindingOptions;

type ClientKey = 'client' | 'contract' | 'schema' | 'store' | 'documents';

type Refuse<Refused extends boolean, Key extends string> = [Refused] extends [true]
  ? { readonly [K in Key]: never }
  : unknown;

type Both<A extends boolean, B extends boolean> = [A, B] extends [true, true] ? true : false;

/** `K` is written in `O` with a value; the optional property of a widened variable is not. */
type Has<O, K extends string> = O extends Readonly<Record<K, NonNullable<unknown>>> ? true : false;

type Written<O, K> = K extends string ? ([Has<O, K>] extends [true] ? K : never) : never;

type Rivals<K, All = K> = K extends unknown ? Exclude<All, K> : never;

type OnePrimary<K> = [Rivals<K>] extends [never]
  ? unknown
  : { readonly [P in Rivals<K> & string]: never };

type Lacks<R, K extends keyof Resource> = R extends unknown
  ? K extends keyof R
    ? [Exclude<R[K], undefined>] extends [never]
      ? true
      : false
    : false
  : false;

type Borrowed<R> = R extends { readonly provider: { readonly ownership: infer P } }
  ? [P] extends ['borrowed']
    ? true
    : false
  : false;

type LacksUrl<R> = OutputsOf<R> extends { readonly url: string } ? false : true;

/** The endpoints `R` certainly offers; `unknown` leaves the question to planning. */
type Offered<R> = 'endpoints' extends keyof R
  ? [Exclude<R['endpoints'], undefined>] extends [never]
    ? Record<never, never>
    : R extends { readonly endpoints: infer E }
      ? E
      : unknown
  : unknown;

type OrUrl<N> = [N] extends [never] ? 'url' : N;

type WantedName<Q> = 'name' extends keyof Q
  ? Q extends { readonly name?: infer N }
    ? OrUrl<Exclude<N, undefined>>
    : 'url'
  : 'url';

/** The endpoint a client factory states it needs; nothing for any other factory. */
type Requirement<F> = F extends {
  readonly endpoint: infer Q extends { readonly protocol: string };
}
  ? { readonly protocol: Q['protocol']; readonly name: WantedName<Q> }
  : never;

type Speaks<E, Q> = Q extends { readonly protocol: infer P; readonly name: infer N }
  ? string extends N
    ? true
    : N extends keyof E
      ? E[N] extends { readonly protocol: infer X }
        ? [X & P] extends [never]
          ? false
          : true
        : false
      : false
  : true;

type Offers<R, Q> = R extends unknown
  ? unknown extends Offered<R>
    ? true
    : Speaks<Offered<R>, Q>
  : true;

type Unmet<R, Q> = Q extends unknown ? ([Offers<R, Q>] extends [false] ? Q : never) : never;

type Reach<R, Q> = [Unmet<R, Q>] extends [never]
  ? unknown
  : { readonly incompatibleEndpoint: never };

type Reachable<R, O> = (O extends { readonly client?: infer F }
  ? { readonly client?: Reach<R, Requirement<F>> }
  : unknown) &
  (O extends { readonly clients?: infer M }
    ? { readonly clients?: { readonly [A in keyof M]: Reach<R, Requirement<M[A]>> } }
    : unknown);

type ClientRules<R, O> = ('contract' extends keyof O
  ? unknown
  : Refuse<Has<O, 'credentials'>, 'credentials'>) &
  Refuse<Both<Has<O, 'contract'>, LacksUrl<R>>, 'contract'> &
  ('client' extends keyof O
    ? unknown
    : 'clients' extends keyof O
      ? unknown
      : Refuse<Has<O, 'clientScope'>, 'clientScope'>) &
  ([Extract<keyof O, ClientKey | 'clients'>] extends [never] ? unknown : NoLocalClient<R>);

type LifetimeRules<R, O> = Refuse<Both<Has<O, 'fresh'>, Has<O, 'isolate'>>, 'fresh'> &
  ('isolate' extends keyof O ? unknown : Refuse<Has<O, 'keep'>, 'keep'>) &
  Refuse<Both<Has<O, 'isolate'>, Lacks<R, 'isolation'>>, 'isolate'> &
  Refuse<Both<Has<O, 'isolate'>, Borrowed<R>>, 'isolate'> &
  Refuse<Both<Has<O, 'fresh'>, Borrowed<R>>, 'fresh'>;

/** What the options `O` must also satisfy next to `R`; a refused option has the type `never`. */
export type Admitted<R, O> = {
  readonly [K in Exclude<keyof O, keyof ClientOptions | keyof BindingOptions>]: never;
} & OnePrimary<Written<O, ClientKey>> &
  Reachable<R, O> &
  ClientRules<R, O> &
  LifetimeRules<R, O>;

/** `client` and `clients` are what the test receives next to the outputs. */
export type Reserved<R> = [Extract<keyof OutputsOf<R>, 'client' | 'clients'>] extends [never]
  ? unknown
  : { readonly reservedOutputName: never };

type Loose = string & Record<never, never>;

type Speaking<E, P> = {
  [K in keyof E]: E[K] extends { readonly protocol: P } ? K : never;
}[keyof E] &
  string;

type Selectable<E> =
  | {
      [K in keyof E]: E[K] extends { readonly protocol: infer P }
        ? { readonly protocol: P; readonly name?: Speaking<E, P> | Loose }
        : never;
    }[keyof E]
  | { readonly protocol: Loose; readonly name?: Loose };

type Selector<R> = { readonly endpoint?: Selectable<Offered<R>> };

/**
 * Refuses nothing: the contextual type of the callbacks written in the options, which also lets the
 * editor suggest the endpoints of `R` that speak the protocol written next to the name. It must not
 * be a union: a variable of a union type would then be inferred as only one of its members.
 */
export type Suggested<R> = ClientOptions &
  Pick<Resource, 'expect'> & {
    readonly client?: Selector<R>;
    readonly clients?: Readonly<Record<string, Selector<R>>>;
  };

type ClientOf<F> = F extends (...args: never[]) => infer P ? Awaited<P> : never;

type ContractClient<C> =
  C extends Generated<infer G> ? G : C extends HttpContract ? HttpClient<C> : never;

type PrimaryOf<O> = O extends { readonly client: infer F }
  ? { readonly client: ClientOf<F> }
  : O extends { readonly contract: infer C }
    ? { readonly client: ContractClient<C> }
    : O extends { readonly schema: infer S extends DatabaseSchema }
      ? { readonly client: RelationalClient<S> }
      : O extends KeyedClient
        ? { readonly client: KeyedClientOf<O> }
        : unknown;

type NamedOf<O> = O extends { readonly clients: infer M }
  ? [keyof M] extends [never]
    ? unknown
    : { readonly clients: { readonly [A in keyof M]: ClientOf<M[A]> } }
  : unknown;

type ScopeOf<O> = [Has<O, 'clientScope'>] extends [true]
  ? { readonly clientScope: 'test' }
  : unknown;

type Requires<O> =
  | (O extends { readonly client?: infer F } ? Requirement<F> : never)
  | (O extends { readonly clients?: infer M }
      ? { readonly [A in keyof M]: Requirement<M[A]> }[keyof M]
      : never);

type Mark<Set extends boolean, Key extends string> = [Set] extends [true]
  ? { readonly [K in Key]: true }
  : unknown;

/** What the binding options ask of the resource, kept so that `with` can ask its replacement. */
type Demands<O> = Mark<Has<O, 'isolate'>, 'isolates'> &
  Mark<Has<O, 'fresh'>, 'freshens'> &
  Mark<Has<O, 'contract'>, 'needsUrl'> &
  ([Requires<O>] extends [never] ? unknown : { readonly requires: Requires<O> });

/** The record `bind` adds for `R` with the options `O`. */
export type Bound<R, O> = (PrimaryOf<O> extends { readonly client: infer C }
  ? ClientBinding<OutputsOf<R>, C>
  : BoundResource<R>) &
  NamedOf<O> &
  ScopeOf<O> &
  Demands<O>;

type Replacement<X> = X extends (...args: never[]) => infer R ? R : X;

type Recheck<Old, R> = R extends Resource
  ? Reserved<R> &
      (Old extends { readonly requires: infer Q } ? Reach<R, Q> : unknown) &
      (Old extends { readonly needsUrl: true }
        ? // A widened resource names no outputs, so nothing is certain about its `url`.
          Refuse<string extends keyof OutputsOf<R> ? false : LacksUrl<R>, 'missingUrl'>
        : unknown) &
      (Old extends { readonly isolates: true }
        ? Refuse<Lacks<R, 'isolation'>, 'cannotIsolate'> & Refuse<Borrowed<R>, 'cannotIsolate'>
        : unknown) &
      (Old extends { readonly freshens: true }
        ? Refuse<Borrowed<R>, 'cannotStartFresh'>
        : unknown) &
      (Old extends { readonly client: unknown } | { readonly clients: unknown }
        ? NoLocalClient<R>
        : unknown)
  : unknown;

/** Asks each replacement of `V` for what its binding already needs, and refuses unbound names. */
export type Rechecked<B extends Bindings, V> = {
  readonly [K in keyof V]: K extends keyof B
    ? B[K] extends ResourceBinding<Record<string, string>>
      ? Recheck<B[K], Exclude<Replacement<V[K]>, undefined>>
      : unknown
    : never;
};

type OptionKey = 'clients' | 'clientScope' | 'isolates' | 'freshens' | 'needsUrl' | 'requires';

type Kept<Old> = [Extract<keyof Old, OptionKey>] extends [never]
  ? unknown
  : Pick<Old, Extract<keyof Old, OptionKey>>;

/** The outputs and view of the replacement, with the clients and options of the binding. */
type Rebound<Old, R> = undefined extends R
  ? Old
  : Old extends ResourceBinding<Record<string, string>>
    ? R extends Resource
      ? (Old extends { readonly client: infer C }
          ? ClientBinding<OutputsOf<R>, C>
          : BoundResource<R>) &
          Kept<Old>
      : Old
    : Old;

/** The bindings of the child `with` returns. */
export type Replaced<B extends Bindings, V> = [keyof V] extends [never]
  ? B
  : {
      readonly [K in keyof B]: K extends keyof V ? Rebound<B[K], Replacement<V[K]>> : B[K];
    };
