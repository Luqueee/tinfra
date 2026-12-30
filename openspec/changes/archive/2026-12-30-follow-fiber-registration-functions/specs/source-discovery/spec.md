## ADDED Requirements

### Requirement: Follow Fiber routes through registration functions

The Fiber analyzer SHALL find a selected `GET`, `POST`, `PUT`, `PATCH` or `DELETE` route that the `main` package reaches through a function returning the `*fiber.App` and through calls passing that app to functions of the same module. Only registrations of a selected method SHALL be interpreted.

#### Scenario: Registration in another package

- **WHEN** `main` calls a constructor that passes the app to `routers.Register(app, auth, deps)` in another package of the module, and that function registers the selected `GET` route
- **THEN** discovery reports the route with the method and path as written, instead of rejecting a non-`POST` indirect form

#### Scenario: Dynamic route stays rejected

- **WHEN** a registration of a selected method has a path that is not a literal and may overlap a selected path
- **THEN** discovery rejects it instead of guessing

### Requirement: Accept Fiber handler factories and provable middleware

A Fiber route handler SHALL be a declared function, a method, or the call of a handler factory: a same-module function without type parameters returning `fiber.Handler` whose body holds only local type declarations followed by `return func(c fiber.Ctx) error { ... }`. The closure SHALL be analyzed like a declared handler; the factory arguments SHALL NOT contribute to the contract.

#### Scenario: Handler factory

- **WHEN** a selected route is `app.Get("/items", auth, handlers.NewList(deps))` and `NewList` returns a closure
- **THEN** discovery analyzes the returned closure without reading the factory arguments

#### Scenario: Unprovable factory

- **WHEN** a factory runs statements other than type declarations before its `return`, or returns something that is not a function literal or not a `fiber.Handler`
- **THEN** discovery rejects the route and does not emit a schema

#### Scenario: Context escapes the handler

- **WHEN** a handler passes the Fiber context to another function or uses an unsupported context method
- **THEN** discovery rejects the route with the located construct

### Requirement: Accept only provable Fiber middleware

Middleware before the handler SHALL be a declared factory whose returned closure reads `Authorization` and ends with `c.Next()`, and SHALL contribute an optional `Authorization` header.

#### Scenario: Middleware with Authorization

- **WHEN** `auth` comes from `middlewares.Auth(secret)` and its closure reads `c.Get("Authorization")` and returns `c.Next()`
- **THEN** discovery reports the `Authorization` header

#### Scenario: Unprovable middleware

- **WHEN** a middleware is a function literal or does not read `Authorization` and continue
- **THEN** discovery rejects the route

### Requirement: Reject ambiguous Fiber registration

A selected Fiber registration, or the call that reaches it, SHALL be rejected as ambiguous when it is inside an `if`, loop, `switch` or `select`, except an `if x != nil { ... }` with no initializer and no `else`, which only guards an optional dependency and cannot choose between two registrations.

#### Scenario: Dependency guard

- **WHEN** the constructor registers the routers inside `if deps != nil { ... }` with no `else`
- **THEN** the registration is not treated as ambiguous

#### Scenario: Ambiguous registration

- **WHEN** a selected registration, or the call that reaches it, is inside any other `if`, an `if` with `else`, a loop, a `switch` or a `select`
- **THEN** discovery rejects it with `conditional registration is ambiguous`
