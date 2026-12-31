import type { Isolation } from '../../runtime/resources';

/** A spec as written, to read what it declares; a member its contract lacks stays an error. */
export type Written<Spec, Contract> = Spec &
  Readonly<Record<Exclude<keyof Spec, keyof Contract>, never>>;

/** Whether it isolates, as far as the spec's type tells; a loose spec is checked at planning. */
export type IsolationFact<Spec> = unknown extends Spec
  ? // Also what `infer` sees of the generic factory: without this it infers nothing from it.
    { readonly isolation?: Isolation }
  : Spec extends { readonly isolation: object }
    ? { readonly isolation: Isolation }
    : 'isolation' extends keyof Spec
      ? { readonly isolation?: Isolation }
      : { readonly isolation?: never };
