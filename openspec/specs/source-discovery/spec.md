## Purpose

Describe static discovery of supported framework operations and the source adapter interface. Evidence: `packages/tinfra/README.md` and `tests/projects/methods/`.

## Requirements

### Requirement: Discover contracts without starting the application

Source adapters SHALL analyze supported framework source into portable HTTP contracts without starting the application or generating clients, and SHALL report unsupported or unproven constructs rather than inventing schemas.

#### Scenario: Analyze an Express route

- **WHEN** a selected supported Express route has statically provable request and response schemas
- **THEN** discovery returns its portable contract without importing or executing the application

#### Scenario: Encounter an unproven schema

- **WHEN** discovery cannot establish a required request or response schema
- **THEN** discovery reports an import error rather than emitting a permissive schema

### Requirement: Select supported framework operations

The built-in discovery adapters SHALL support the documented static subsets of Express, Fastify, Fiber and Gin, with selected operation methods defaulting to POST where omitted.

#### Scenario: Discover Fastify schema declarations

- **WHEN** a selected supported Fastify route declares a numeric 2xx response schema
- **THEN** discovery reads its declared JSON schemas without executing the handler

#### Scenario: Reject unsupported Fastify behavior

- **WHEN** a selected route depends on unsupported hooks, shared schemas, third-party plugins or dynamic routes
- **THEN** discovery rejects it instead of inferring their behavior

#### Scenario: Analyze Go source

- **WHEN** a Fiber or Gin source cache miss is analyzed
- **THEN** discovery requires a local Go 1.25 or newer toolchain, although the analyzer itself ships with `tinfra`

### Requirement: Register external source adapters

The exported `tinfra` object SHALL permit third-party source adapters in an attached `adapters` array to validate options, discover contracts and fingerprint inputs, without overriding built-in source kinds.

#### Scenario: Disable unsafe caching

- **WHEN** a source adapter cannot safely fingerprint its inputs
- **THEN** it can return `undefined` to avoid caching that analysis

### Requirement: Bound static discovery to provable source

Discovery SHALL select explicit operation IDs, methods and paths and report unsupported or unproven constructs instead of treating guesses as contracts. Express SHALL reject request body reads on GET and DELETE; Fastify SHALL require a declared numeric 2xx response schema. Source analysis SHALL NOT require starting the application, but configuration and third-party adapters are trusted executable code, not a sandbox.

#### Scenario: Infer an Express query

- **WHEN** a selected route uses supported constant query field bindings with early string or string-array guards
- **THEN** discovery can infer those parameters; dynamic keys, spreads and unproven values are rejected

#### Scenario: Use a Go analyzer

- **WHEN** a selected Fiber or Gin route uses the supported static subset
- **THEN** the helper analyzes the source into the portable HTTP model; a cache miss requires Go 1.25

Evidence: [ADR 0007](../../../docs/decisions/0007-fastify-source-adapter.md), [ADR 0008](../../../docs/decisions/0008-shared-discovery-core.md), [ADR 0009](../../../docs/decisions/0009-go-source-architecture.md), [adapter documentation](../../../packages/tinfra/README.md). Static analysis is limited to the supported subsets and does not establish application behavior beyond them.

### Requirement: Discover web capabilities with explicit provenance

The resolver SHALL report web capabilities, levels, provenance and conflicts, diagnose unsupported or ambiguous facts without guessing, and respect explicit level caps. Automatic selection SHALL use local project and Tinfra configuration evidence. `--type web` MAY resolve source-type ambiguity, not target, project, command or port. Built-in and third-party adapters SHALL follow the same capability contract and conformance checks.

#### Scenario: Automatically detect one supported web target

- **WHEN** generic `tinfra generate` finds exactly one supported web target from local project and configuration evidence
- **THEN** it selects the existing web adapters without requiring a hand-authored web JSON contract and preserves generation of other configured sources

#### Scenario: Type selection resolves source-type ambiguity only

- **WHEN** source-type detection is ambiguous and the user supplies `--type web`
- **THEN** Tinfra selects web discovery but still reports and refuses to guess any ambiguous web target, project, start command or port

#### Scenario: Several web targets are candidates

- **WHEN** local evidence identifies multiple possible web targets and no existing explicit resource selection uniquely selects one
- **THEN** Tinfra reports the candidates and requires an explicit selection rather than choosing one

#### Scenario: Only observation is available

- **WHEN** no registered adapter proves a static route convention and an explicitly authorized observation is available
- **THEN** the resolver reports N0 and observed facts, and does not claim N1 route coverage

#### Scenario: Unknown route convention

- **WHEN** a project uses a route convention unsupported by the selected static adapter
- **THEN** discovery reports the limitation without fabricating routes or parameter types

#### Scenario: Discover an SSR framework's declared routes

- **WHEN** a supported Next.js App Router or React Router v7 or v8 Framework project uses the documented static subset
- **THEN** its adapter reports page route patterns and source provenance without starting or executing the application
- **AND** dynamic segments are represented as parameters, without inventing parameter values or claiming that a route is reachable at runtime

#### Scenario: Discovery uses bounded installed-package metadata

- **WHEN** a bounded project reader supports explicit installed-manifest reads
- **THEN** a framework adapter requests only its package manifest through that capability and verifies both package identity and supported version
- **AND** unavailable, truncated, mismatched or escaping metadata remains unknown rather than being inferred from a declared dependency or lockfile

#### Scenario: Static SSR routes do not establish auth or runtime reachability

- **WHEN** static analysis reports an SSR route that has not been reached during an authorized observation
- **THEN** the result does not claim that the route is reachable or disclose its authenticated state, and reports authentication or runtime reachability as unknown rather than attempting login or guessing

#### Scenario: Framework routing exceeds the supported subset

- **WHEN** routing uses an unsupported convention, dynamically computed configuration, rewrite or custom root whose effect cannot be established
- **THEN** discovery reports the affected coverage as incomplete and does not silently omit routes or claim the inferred URLs are complete

#### Scenario: SSR page is observed

- **WHEN** an explicitly authorized observation visits a running SSR application
- **THEN** it reports the semantic page facts actually observed independently of the server framework and preserves their observed provenance

#### Scenario: User caps the level

- **WHEN** the caller caps discovery at N0
- **THEN** the resolver does not run N1 or higher discovery

#### Scenario: Combine static SSR routes and observed pages

- **WHEN** an explicit live generation selects supported static route discovery and observation for a Next.js App Router or React Router v7 or v8 Framework application
- **THEN** it combines static route facts with observed semantic page facts, retains static versus observed provenance, and reports conflicts or incomplete coverage. A successful visit establishes reachability only in that observation run and context; it does not establish future reachability or complete coverage.

### Requirement: Support bounded framework route conventions

The N1 resolver SHALL use capability adapters implementing a shared technology-neutral contract for Next.js App Router and React Router v7 or v8 Framework. Unsupported constructs SHALL be diagnosed instead of evaluated or guessed; API handlers SHALL NOT be presented as pages. Adapter version ranges and behavior SHALL be validated against public framework fixtures before compatibility is claimed.

#### Scenario: Discover Next.js pages

- **WHEN** an App Router project uses page files under `app` or `src/app`, literal segments, single `[id]` segments and route groups
- **THEN** the adapter reports the corresponding page patterns and parameter names with source provenance

#### Scenario: Discover React Router pages

- **WHEN** `app/routes.ts` uses literal `route`, `index`, `layout` and `prefix` helper configurations, including nested routes and `:id` segments
- **THEN** the adapter reports the corresponding page patterns and parameter names with source provenance

### Requirement: Bound explicit live web observation

N0 requires an explicit request and existing-policy consent, not the request alone. Before app or browser startup, Tinfra SHALL disclose the exact command, fixed port, target, deadline, page/depth/element/link limits and risks. Non-interactive execution SHALL fail closed without an existing approved allow policy. Static discovery and `generate --check` SHALL stay offline. Live discovery SHALL obey fixed-port, ownership, deadline and coverage protections.

#### Scenario: Live results do not use a source-only cache

- **WHEN** Tinfra performs live observation
- **THEN** it does not reuse results from a source-only cache

#### Scenario: Dedicated observation browser is closed

- **WHEN** an authorized live observation starts a browser
- **THEN** it owns a dedicated browser process/session for that observation and closes it on success, failure, deadline or cancellation, without borrowing or reusing an existing user browser session

#### Scenario: Raw accessibility data is filtered transiently

- **WHEN** native CDP accessibility data includes sensitive names during observation
- **THEN** it may pass transiently through local controller memory and is immediately filtered to the bounded semantic facts needed for discovery; raw accessibility replies are never logged, serialized, cached or persisted, and consent discloses this handling

#### Scenario: Observation limits are not isolation guarantees

- **WHEN** Tinfra reports its page, depth, time, element or link limits
- **THEN** it does not claim hard CPU or memory enforcement, OS sandboxing, or network containment

#### Scenario: Link leaves the initial origin

- **WHEN** an observed link points outside the initial origin
- **THEN** Tinfra does not select it for exploration and reports the omission, without claiming that other browser traffic to that origin is blocked
- **AND** link selection stays on the initial origin and does not intercept browser traffic

#### Scenario: Navigation redirects outside the initial origin

- **WHEN** a selected navigation redirects to another origin
- **THEN** observation reports the redirect and does not explore that destination further
- **AND** it does not claim that the redirect request was blocked

#### Scenario: Observation reaches a bound

- **WHEN** traversal or enumeration reaches a configured page, depth, time, element or link limit
- **THEN** it stops or truncates the affected work and reports incomplete coverage rather than presenting a complete route map

#### Scenario: Observation is cancelled

- **WHEN** the caller cancels an active crawl
- **THEN** owned browser and managed application resources are released and borrowed application resources remain running

#### Scenario: Managed application uses its fixed port

- **WHEN** the user requests live discovery for an application with an unambiguously configured service and grants consent after the command and risk notice are shown
- **THEN** Tinfra starts that configured service on its fixed port, observes it, and stops the process it started when the operation completes, fails or is cancelled

#### Scenario: Fixed port is occupied

- **WHEN** the configured fixed port is occupied before the managed application starts
- **THEN** Tinfra reports the conflict and neither starts the application nor reuses or stops the existing listener

#### Scenario: Observation is declined

- **WHEN** the user declines the execution consent
- **THEN** Tinfra starts neither the application nor an observation browser and reports that live evidence was not collected

#### Scenario: Check remains offline

- **WHEN** `tinfra generate --check` runs for a project that supports web discovery
- **THEN** Tinfra performs local discovery only, starts no application or browser, makes no discovery-generated network requests, and reports missing live evidence instead of claiming current live coverage

#### Scenario: Non-interactive live request fails closed

- **WHEN** live observation is requested in a non-interactive execution without an existing approved allow policy for that exact execution
- **THEN** Tinfra starts neither an application nor a browser and reports that consent is unavailable

#### Scenario: Generation flag does not grant consent

- **WHEN** `tinfra test --generate` is requested and generation requires live observation
- **THEN** Tinfra obtains consent after presenting the exact configured command, fixed port, bounds and risks before any application or browser startup; no separate live option is required

### Requirement: Observe with native browser behavior

N0 observation SHALL use the native Playwright or Puppeteer browser on supported platforms with standard browser isolation and normal JavaScript. Tinfra SHALL NOT restrict methods, external resources, redirects or other natural browser traffic, and SHALL NOT automatically click controls or fill or submit forms. Observation SHALL NOT claim network or host containment.

#### Scenario: Page initiates requests and loads external resources

- **WHEN** page JavaScript sends a non-GET request or loads a third-party resource during observation
- **THEN** the browser handles it normally and observation does not report it as blocked by Tinfra
- **AND** any resulting real application effects or data disclosures remain possible despite the absence of automatic interactions

#### Scenario: Page contains interactive controls

- **WHEN** an observed page contains buttons or forms
- **THEN** Tinfra enumerates supported semantic facts without automatically clicking, filling or submitting them

### Requirement: Release observation resources

Owned browser resources SHALL be released on success, failure and cancellation. The supplied application remains borrowed and SHALL NOT be stopped.

#### Scenario: Observation ends

- **WHEN** observation finishes, fails or is cancelled after creating owned browser resources
- **THEN** those resources are released and the borrowed application remains running

### Requirement: Disclose observation risks and limitations

Before consent and in the observation result, the system SHALL disclose the target, interaction policy, configured bounds and coverage limitations, and that normal JavaScript and browser requests of any method, including third-party traffic, can cause real effects or disclose data. It SHALL report incomplete coverage rather than claim a complete map or traffic containment.

#### Scenario: Consent is not granted

- **WHEN** the user declines explicit live observation
- **THEN** no observation browser is launched or navigation initiated

#### Scenario: Observation coverage is incomplete

- **WHEN** a bound, navigation error, dynamic content or an external redirect limits discovery
- **THEN** the result reports the applicable limitation and does not claim complete coverage

### Requirement: Minimize and disclose web observation data

Live discovery SHALL minimize collected evidence and disclose privacy risks and ordinary page-request effects before consent and in its results.

#### Scenario: An observed URL contains private components

- **WHEN** navigation or a link URL contains credentials, query parameters or a fragment
- **THEN** discovery may use the URL for navigation but omits its credentials, query and fragment from public evidence and diagnostics, and excludes configured secret values

#### Scenario: A page exposes sensitive visible text

- **WHEN** an observed accessible name or URL path segment may contain sensitive data
- **THEN** the risk notice before consent and the result disclose that visible names and URL path segments may contain sensitive data; Tinfra does not claim generic redaction can identify all such values

#### Scenario: A page sends requests during observation

- **WHEN** page JavaScript sends requests or loads third-party resources during observation
- **THEN** discovery retains only bounded semantic facts and same-origin links needed for discovery, captures no page or network bodies, and discloses before consent and in the result that normal JavaScript and browser requests (including third-party requests) may cause effects or disclose data

### Requirement: Participate in coordinated generation and test execution

Web discovery SHALL contribute to the shared project plan through its existing source adapter. Local resource/importer generators SHALL join through capabilities exposed by existing resources or importers; no second user-maintained registry is needed. Generators declare dependencies explicitly, not from resource or runtime edges.

#### Scenario: Web, non-web and resource generators share one plan

- **WHEN** a project configures web and non-web sources or local resource/importer generators
- **THEN** Tinfra resolves and plans every configured generator together, preserving existing source and resource selection behavior and producing deterministic order from explicit generator dependencies

#### Scenario: Planned outputs collide or a dependency is invalid

- **WHEN** project-wide planning finds duplicate output paths, an unknown generator type, a missing dependency, or a dependency cycle
- **THEN** Tinfra reports the conflict and performs no generation writes or test execution

#### Scenario: Compose name cannot be inferred

- **WHEN** Compose generation has multiple input files, an ambiguous input basename, or an inferred output collision
- **THEN** planning fails before writes and asks for an explicit name; it does not select `stack` or overwrite another output

### Requirement: Order generation before tests

With `tinfra test --generate`, Tinfra SHALL complete planning and local generation before acquiring test resources and SHALL stop tests on failure. Ordinary tests SHALL check local generated artifacts before resource acquisition without generating them. Live database introspection remains explicit and outside project generation and offline checks.

#### Scenario: Generation is explicitly requested before tests

- **WHEN** the user supplies the approved generation-before-test option
- **THEN** Tinfra completes the project-wide plan and all requested local generation before acquiring test resources, and starts no tests if generation fails

#### Scenario: Tests use existing generated web artifacts

- **WHEN** tests run without the generation-before-test option and a required web artifact is missing or stale
- **THEN** Tinfra reports the artifact problem before resource acquisition, without generating it, observing a page, making discovery-generated network requests, or using stale live evidence

#### Scenario: Database introspection remains explicit

- **WHEN** a test or `tinfra generate --check` runs for a project with an introspectable database resource
- **THEN** Tinfra checks only local generation artifacts and does not acquire the database or introspect it; the user must invoke `tinfra introspect` explicitly

#### Scenario: Partial generation fails

- **WHEN** a write fails after one or more planned artifacts were written
- **THEN** Tinfra reports the failed output and the partial result accurately, stops further generation and tests, and does not claim transaction-wide rollback or atomicity

### Requirement: Negotiate bounded discovery by browser engine

The resolver SHALL gate live bounded discovery on the selected underlying browser engine, not the Playwright or Puppeteer driver alone. Support requires enforced bounds and passing conformance. Unsupported engines SHALL be reported without claiming model completion or substituting guesses or unbounded snapshots.

#### Scenario: Bounded discovery is unsupported for the selected engine

- **WHEN** the selected Playwright or Puppeteer browser engine has no implementation proven to enforce discovery bounds and pass shared conformance
- **THEN** the resolver reports bounded discovery as unsupported before claiming model completion, without substituting another engine or guessing; ordinary browser use remains available

#### Scenario: Chromium capability is validated per driver

- **WHEN** bounded discovery is declared supported for Chromium
- **THEN** shared positive conformance has passed for both Playwright and Puppeteer on Chromium; an individual CDP accessibility-node request alone is not treated as proof

### Requirement: Provision browsers only after observation consent

The live observation flow SHALL disclose when it may download the selected Chromium revision on first use and SHALL NOT begin provisioning until the existing live observation consent is granted. Static discovery and offline drift checks SHALL NOT provision a browser. If provisioning fails or is cancelled after starting a service, the existing service and browser teardown guarantees SHALL still apply.

#### Scenario: Consent is declined or unavailable

- **WHEN** a CLI live observation would need to provision Chromium and the user declines or cannot grant the existing required consent
- **THEN** Tinfra starts no application or browser and downloads no browser binary

#### Scenario: Provisioning fails after consent

- **WHEN** an authorized first-use browser download fails or is cancelled
- **THEN** Tinfra reports the failure and releases the resources it already acquired

### Requirement: Follow Fiber routes through registration functions

The Fiber analyzer SHALL find a selected `GET`, `POST`, `PUT`, `PATCH` or `DELETE` route that the `main` package reaches through a function returning the `*fiber.App` and through calls passing that app to functions of the same module. Only registrations of a selected method SHALL be interpreted.

#### Scenario: Registration in another package

- **WHEN** `main` calls a constructor that passes the app to `routers.Register(app, auth, deps)` in another package of the module, and that function registers the selected `GET` route
- **THEN** discovery reports the route with the method and path as written, instead of rejecting a non-`POST` indirect form

#### Scenario: Dynamic route stays rejected

- **WHEN** a registration of a selected method has a path that is not a literal, or a literal pattern that may overlap a selected path
- **THEN** discovery rejects it instead of guessing

### Requirement: Accept Fiber handler factories and provable middleware

A Fiber route handler reached through registration functions SHALL be a declared function, a method, or the call of a handler factory: a same-module function without type parameters returning `fiber.Handler` whose body holds only local type declarations followed by `return func(c fiber.Ctx) error { ... }`. The closure SHALL be analyzed like a declared handler; the factory arguments SHALL NOT contribute to the contract.

#### Scenario: Handler factory

- **WHEN** a selected route is `app.Get("/items", auth, handlers.NewList(deps))` and `NewList` returns a closure
- **THEN** discovery analyzes the returned closure without reading the factory arguments

#### Scenario: Unprovable factory

- **WHEN** a factory runs statements other than type declarations before its `return`, or returns something that is not a function literal or not a `fiber.Handler`
- **THEN** discovery rejects the route and does not emit a schema

#### Scenario: Context escapes the handler

- **WHEN** a handler passes the Fiber context to a function that is not a proven helper or uses an unsupported context method
- **THEN** discovery rejects the route with the located construct

### Requirement: Accept only provable Fiber middleware

In a registration reached through registration functions, middleware before the handler SHALL be a declared factory whose returned closure reads `Authorization` and ends with `c.Next()`, and SHALL contribute an optional `Authorization` header.

#### Scenario: Middleware with Authorization

- **WHEN** `auth` comes from `middlewares.Auth(secret)` and its closure reads `c.Get("Authorization")` and returns `c.Next()`
- **THEN** discovery reports the `Authorization` header

#### Scenario: Unprovable middleware

- **WHEN** a middleware is a function literal or does not read `Authorization` and continue
- **THEN** discovery rejects the route

### Requirement: Reject ambiguous Fiber registration

A selected Fiber registration reached through registration functions, or the call that reaches it, SHALL be rejected as ambiguous when it is inside an `if`, loop, `switch` or `select`, except an `if x != nil { ... }` with no initializer and no `else`, which only guards an optional dependency and cannot choose between two registrations.

#### Scenario: Dependency guard

- **WHEN** the constructor registers the routers inside `if deps != nil { ... }` with no `else`
- **THEN** the registration is not treated as ambiguous

#### Scenario: Ambiguous registration

- **WHEN** a selected registration, or the call that reaches it, is inside any other `if`, an `if` with `else`, a loop, a `switch` or a `select`
- **THEN** discovery rejects it with `conditional registration is ambiguous`

### Requirement: Ignore effect-only Fiber context helpers

A Fiber handler MAY pass its context to a non-generic function of the same module (a chain of at most three such functions, no recursion) that returns nothing and uses the context only for `Set`, `Append`, `Locals(key, value)` or for calls to other effect-only helpers. A call statement to it SHALL NOT change the contract.

#### Scenario: Effect-only helper

- **WHEN** a handler calls `stamp(c, q)` whose body only calls `c.Set` and `httplocals.Stash(c, ...)`, the latter in another package of the module
- **THEN** discovery analyzes the rest of the handler as if the call were absent

### Requirement: Read Fiber request bodies through a proven helper

A helper of the form `func(fiber.Ctx, any) error` or `(bool, error)` whose only use of the context, besides effect-only ones, is `Body()` and whose destination only flows into `json.Unmarshal` SHALL be accepted as the binding guard `if err := read(c, &body); err != nil { return <JSON response> }` (or `_, err :=`). The request schema SHALL be the one of the static type of `body`, as for `c.Bind().JSON(&body)`. The empty-body flag SHALL NOT be used.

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
