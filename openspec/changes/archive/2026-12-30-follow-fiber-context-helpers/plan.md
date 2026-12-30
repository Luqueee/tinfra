# Follow Fiber helpers that receive the context

After the registration functions and handler factories of #193, the first handlers of `api-music` fail inside their bodies: `HANDLER: context cannot escape to an unsupported operation` and `unsupported context method Context`. The analyzer rejected every use of the context that was not a method call on it, so any helper taking `c fiber.Ctx` blocked the route. This is an analyzer rule, not a new API: no public symbol of `tinfra` is added.

## Phase 1 — Analyzer

- [x] `context_helpers.go` classifies a same-module, non-generic function receiving the context, from its body alone (see the spec delta): effect-only, body reader, response writer.
- [x] Effect-only calls are dropped before the handler shape is checked (`request`), and accepted in method handlers (`typedJSONHandler`).
- [x] A body reader is accepted as the binding guard of the strict handler path; the request schema is unchanged from `c.Bind().JSON(&body)`.
- [x] A response writer in `return helper(c)` is analyzed by the existing response rule, located in the helper.
- [x] Go tests: helpers of each kind (including one in another package) and a rejection for each excluded use. A generation test against a real Fiber module.
- [x] Documented in the package README. No public API change.

## Why this subset is sound

The helper's body is the only evidence, so the rule admits a role only when the context parameter can do nothing else. Effect-only helpers cannot read the request, so they cannot change what the contract says; header and locals writes are not part of it. A body reader that only calls `Body()` and only hands its destination to `json.Unmarshal` decodes the request body into exactly the static type at the call site. Writers reuse the handler's own response rule, which already requires a constant status and a literal Fiber Map, so no schema is invented.

## Still rejected

- Generic helpers (`sendFreeText[T]`), methods, interface calls, closures and functions of other modules receiving the context.
- Helpers that read the context (`Get`, `Query`, `Context()`, `Locals(key)`), store it, capture it, recurse or forward it more than three levels.
- Response helpers whose status is dynamic (`c.Status(r.GetStatusCode())`) or whose body is a parameter or an envelope type. Statuses of an envelope such as `api-music`'s `result.Data[T]` are the lowest status of runtime-appended errors, and its `MarshalJSON` decides at runtime whether `data` is present, so neither the set of statuses nor the body can be proven from the source.
- Body readers in method handlers (`typedJSONHandler` still requires `json.NewDecoder(bytes.NewReader(c.Body()))`), and in the strict path any body that is not flat string fields.
- Body readers whose error is returned instead of answered (`if _, err := ParseJSONBody(c, &body); err != nil { return err }`): the 400 comes from a global error handler that is not analyzed.

## Open questions

- Should an envelope response such as `result.Data[T]` be modelled by a dedicated rule (statuses limited to those the handler can prove it appends, body from the generic argument), or should the service return constant statuses for the analyzer to accept?
- Should a body reader that returns its error to a global error handler be accepted, leaving the error status undeclared, or must the handler answer the error itself?
- Should the strict string-fields handler path be replaced by the typed one for factory closures, so `[]any`/`any` fields and typed struct responses become possible?
