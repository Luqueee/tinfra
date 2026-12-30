# Follow Fiber routes through registration functions and handler factories

A service such as `api-music` builds its app in `buildApp`, calls `routers.RegisterXxx(app, authMw, deps)` from another package and registers `app.Get("/x", authMw, handlers.NewX(deps))`. The Fiber analyzer already followed the app through calls into other packages of the module, but only for `POST`, and it only accepted a declared function or method as handler. Three rejections followed, each from a different rule:

1. `root` must be a `main` package (`cmd/server`, not the module root). Unchanged: it is a loader rule.
2. `indirect route form supports only POST`: `indirectRoutes` refused any selected method other than `POST` before looking at a route.
3. `conditional registration is ambiguous`: not the factory form and not two registrations. `buildApp` calls the routers inside `if deps != nil { ... }`, and the analyzer treated every `if` around a selected registration, or around the call that reaches it, as conditional.

## Phase 1 — Analyzer

- [x] The indirect form matches `GET`, `POST`, `PUT`, `PATCH` and `DELETE` by method and path. Only registrations of a selected method are interpreted, so a non-literal path of an unselected method no longer blocks the analysis.
- [x] A handler factory call is a handler: the closure it returns is analyzed as a declared handler. Rule: same-module function without type parameters, result `fiber.Handler`, body of local type declarations then `return func(c fiber.Ctx) error { ... }`.
- [x] `if x != nil { ... }` without initializer or `else` does not make a registration conditional.
- [x] Go tests with a fixture of main + routers + handlers + middleware packages and rejection cases; TypeScript generation test against a real Fiber module.
- [x] Documented in the package README. No public API change.

## Still rejected

- Dynamic paths, groups, `app.All`/`Add`/`Route`, handlers held in variables, hooks.
- Any other control flow around a selected registration or around the call reaching it.
- Middleware that is not a declared factory reading `Authorization` and ending with `c.Next()` (this is stricter than "any plain `fiber.Handler`" and is unchanged).
- Handlers that pass the Fiber context to other functions, use unsupported context methods or whose responses and request bodies cannot be proven. Real handlers that call helpers such as `ParseJSONBody(c, &body)` or `StashEnvelope(c, r)` remain unsupported.

## Open questions

- A route inside `if deps != nil` exists only when that dependency is wired. The contract describes it as present. Is that acceptable, or should the nil guard require a flag on the source operation?
- Should middleware be accepted when it is any `fiber.Handler` value, without proving the `Authorization` read? That would drop the header from the contract; the current rule keeps it.
- Answered in `follow-fiber-context-helpers`: helpers that receive the context are classified by an analyzer rule (no public API); envelope responses with a dynamic status stay rejected.
- ADR 0009 documents the Gin subset only; does the maintainer want a Fiber section there?
