# Add `pipe` to the Tinfra builder

The maintainer approved a fluent, typed `pipe` on `Tinfra`. The `labs` project composes about fifteen helpers, each `withX(t)` taking the previous stack and returning `t.bind(...)`; nested they read inside out (`withC(withB(withA(tinfra.use(docker()))))`). `tinfra.use(docker()).pipe(withA).pipe(withB).pipe(withC)` reads in application order.

## Phase 1 — API

- [x] `Tinfra<B>.pipe<R>(fn: (self: this) => R): R`, implemented in `Root` as `fn(this)`; single-function form only.
- [x] Delta spec for `environment-lifecycle`, README and projects guide, API report.

## Phase 2 — Proof

- [x] Unit tests: returns the result, same instance, no mutation, propagated throw, a later `bind` sees a derived stack.
- [x] Type tests (`typetest/runtime/environment/pipe.test-d.ts`): a step that needs a missing binding fails to compile, the result exposes each step's bindings, equals the nested form, `R` is free.
- [x] Distribution consumer `project/consumer-pipe.{ts,mjs}`.
- [x] Compile-time cost, 20 generic `bind` helpers, TypeScript 6.0.3 `--extendedDiagnostics` (throwaway benchmark outside the repo): nested 6,467 instantiations, 3,905 types, 221 MB; `pipe` 7,658 instantiations, 4,518 types, 226 MB; check time 0.05 s versus 0.07 s. At 60 helpers: 14,947 versus 18,498 instantiations. Growth is linear and well under 2x, so no alternative type was needed.

## Decisions

- `fn` takes `this`, not `Tinfra<B>`: with `Tinfra<B>` the class `Root<B>` stopped being assignable between its own stacks (TS2394 on the `use` and `bind` overloads), because `B` would appear in a parameter of a parameter. `this` keeps every stack covariant, and generic helpers `<B>(t: Tinfra<B>) => t.bind(...)` infer `B` from the receiver.
- `R` is unconstrained: helpers in `labs` return derived stack types, and a step may also end the chain with a value (`pipe((t) => t.sources())`). Constraining it to `Tinfra` would add nothing the next step's parameter type does not already check.
- A helper typed `(t: Tinfra<{ db }>)` also accepts a wider stack, exactly as the nested call does; `pipe` neither adds nor removes that looseness.
- `pipe` does not copy: descriptions are immutable, so `fn` can only produce a new one.

## Open questions

- Effect's `pipe` accepts several functions in one call (`pipe(a, b, c)`). This change adds only the single-function form: one call per step already type-checks, and overloads for 2..N steps add API surface and instantiation cost. If wanted, add the overloads in a later change.
- Async steps (`pipe` returning a promise) are not supported specially: `R` would be a `Promise` and the next `.pipe` would not exist on it.
