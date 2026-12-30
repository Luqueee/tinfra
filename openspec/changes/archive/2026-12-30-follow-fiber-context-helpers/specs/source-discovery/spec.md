## ADDED Requirements

### Requirement: Ignore effect-only Fiber context helpers

A Fiber handler MAY pass its context to a non-generic function of the same module (at most three levels of forwarding, no recursion) that returns nothing and uses the context only for `Set`, `Append`, `Locals(key, value)` or for calls to other effect-only helpers. A call statement to it SHALL NOT change the contract.

#### Scenario: Effect-only helper

- **WHEN** a handler calls `stamp(c, q)` whose body only calls `c.Set` and `httplocals.Stash(c, ...)`, the latter in another package of the module
- **THEN** discovery analyzes the rest of the handler as if the call were absent

### Requirement: Read Fiber request bodies through a proven helper

A helper of the form `func(fiber.Ctx, any) error` or `(bool, error)` whose only use of the context is `Body()` and whose destination only flows into `json.Unmarshal` SHALL be accepted as the binding guard `if err := read(c, &body); err != nil { return <JSON response> }` (or `_, err :=`). The request schema SHALL be the one of the static type of `body`, as for `c.Bind().JSON(&body)`. The empty-body flag SHALL NOT be used.

#### Scenario: Body reader helper

- **WHEN** a `POST` handler runs `var body input; if _, err := parseBody(c, &body); err != nil { return invalid(c) }` and `parseBody` reads `c.Body()` into `json.Unmarshal(raw, dst)`
- **THEN** the request schema comes from the fields of `input`

### Requirement: Inline Fiber response writers with a provable response

A helper whose body is only effect-only calls followed by `return c.Status(<constant>).JSON(<Fiber Map literal>)` SHALL be analyzed as if that return were written in the handler, with the response located in the helper.

#### Scenario: Response helper

- **WHEN** a `GET` handler returns `bad(c)` whose body is `return c.Status(400).JSON(fiber.Map{"error": "bad"})`
- **THEN** discovery reports the 400 response located in `bad`

#### Scenario: Response that is not provable

- **WHEN** a response helper writes `c.Status(r.GetStatusCode())` or takes the body from a parameter
- **THEN** discovery rejects the route instead of guessing the statuses or the schema

### Requirement: Reject other uses of the Fiber context in helpers

Any other use of the context by a helper SHALL be rejected with the located construct.

#### Scenario: Context escapes through a helper

- **WHEN** a helper stores the context, captures it in a closure, goroutine or `defer`, reads it, forwards it to a method, interface, closure, generic function, function of another module or non-effect-only helper, or recurses
- **THEN** discovery rejects the route and does not emit a schema
