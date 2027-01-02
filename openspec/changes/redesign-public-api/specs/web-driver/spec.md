# Proposed 1.0 delta: browser sessions and passive HTTP evidence ([D18–D22](../../plan.md), draft ADR 0014, TINFRA-SPECIFICATION §§7–11)

## MODIFIED Requirements

### Requirement: Launch and release browsers through a port

A driver value SHALL own launch, contexts and pages through a technology-neutral port. Its native page type MAY flow through an opaque generic to the consumer, never a concrete dependency of the core. Closing a browser or context SHALL be idempotent. Cancellation and failures SHALL unwind acquired resources and pending work without replacing the original cause.

#### Scenario: Close twice

- **WHEN** a caller closes a browser or context twice, including disposal by its owner
- **THEN** it releases its resources once, with no second side effect

#### Scenario: Abort during launch

- **WHEN** the signal aborts before launch completes or while a page is opening
- **THEN** the caller receives cancellation and no process, context, listener or page from the cancelled acquisition leaks

#### Scenario: Release after a failed test

- **WHEN** a standalone scope or managed test using a page fails
- **THEN** its context and events close, a standalone browser closes with its owner, and an unrelated test's browser session remains usable

### Requirement: Keep browsers out of the minimal path

`tinfra` SHALL ship the JavaScript browser SDKs as dependencies. Import, installation, declaration and unrelated calls SHALL NOT launch or provision a browser. Only the selected adapter may evaluate its SDK on launch. Exporting native page types SHALL NOT introduce a runtime import or require a consumer to install an unrelated optional peer. Distribution and authorized launch-time provisioning follow D01 and the applicable packaging policy.

#### Scenario: Cold import

- **WHEN** an installed consumer imports composition and protocol entries, declares a driver and runs a manual HTTP call
- **THEN** no browser SDK is evaluated, binary fetched or process started, and no unrelated optional peer is required for type checking

### Requirement: Provide a Playwright driver value

`playwright()` from `tinfra/engines` SHALL preserve the SDK's own page type on `native`, including through a managed binding. Its packaged SDK SHALL resolve without a separate install and load only at launch. Default Chromium launches SHALL follow the provisioning requirement. Explicit Firefox or WebKit selections SHALL use the installed browser and SHALL NOT silently fall back.

#### Scenario: Drive an installed browser

- **WHEN** a compatible installed Playwright browser is selected
- **THEN** the portable page works and native role, frame and download operations type-check against the selected SDK without a cast

#### Scenario: Browser is absent

- **WHEN** the default Chromium browser is absent
- **THEN** the driver provisions a compatible revision under the launch contract

#### Scenario: Peer is absent

- **WHEN** the packaged Playwright SDK cannot be loaded despite being an installed dependency
- **THEN** launch reports the broken Tinfra installation rather than asking the caller to manage a separate peer; unrelated operations still work

#### Scenario: A requested non-Chromium browser is absent

- **WHEN** a caller explicitly requests Firefox or WebKit and the selected browser is not available
- **THEN** launch reports that prerequisite without downloading Chromium or switching browser types

### Requirement: Provide a second engine for the shared browser port

`puppeteer()` from `tinfra/engines` SHALL implement the same portable contract and preserve the Puppeteer page type on `native`. An erased or unproven native type SHALL remain `unknown`. Its packaged SDK SHALL resolve only on launch; importing SHALL NOT load it or download browsers. A default Chromium launch SHALL follow the provisioning requirement. Its supported engine set SHALL be explicit and separate from any discovery or capture claims.

#### Scenario: Both engines serve the same consumer

- **WHEN** a test runs with either driver against the same supported fixture
- **THEN** navigation, portable interaction, observation and disposal use the same contract; a Puppeteer page exposes its own locators and rejects Playwright-only methods in TypeScript

#### Scenario: An unsupported browser is requested

- **WHEN** a caller requests Firefox, WebKit or another browser family the selected Puppeteer driver does not support
- **THEN** the driver rejects the request explicitly, without fetching or opening Chromium as a substitute

#### Scenario: Puppeteer prerequisites are absent

- **WHEN** the default Chromium browser is absent or the packaged Puppeteer SDK cannot be resolved
- **THEN** it provisions Chromium if the installation is intact, or reports an actionable Tinfra installation error if the SDK is missing

### Requirement: Inject a typed web client into tests

`web.bind(driver)` SHALL select a compatible HTTP endpoint and supply a test-scoped, lazy client without requiring a model, proxy or imported generated file in the test. A selected model SHALL follow the binding and output root. A compatible browser process may be reused within one worker; each `open` SHALL create an isolated context and page. Application lifetime and fixed-port behavior remain independent.

#### Scenario: Exercise a declared page

- **WHEN** a test opens a modeled page and uses its named controls through `ui`
- **THEN** it uses the reviewed or observed locators of that page and retains `native`, portable `locate` and the bounded request log on the same live page

#### Scenario: Independent tests

- **WHEN** two tests run concurrently or a single test calls `open()` twice on a compatible worker
- **THEN** the default is one lazily acquired process per worker and compatible launch configuration, but cookies, storage profiles, events, pending observations and disposal belong to separate contexts
- **AND** neither the application nor a fresh browser context implies a fresh database or a new identity for each internal check case

#### Scenario: Page action fails

- **WHEN** setup, navigation, interaction or a test assertion fails or cancellation wins
- **THEN** the owning scope releases the page and context, leaves other tests alone, and reports cleanup failures separately; the worker closes its owned process on exit

#### Scenario: No generated model or controller

- **WHEN** a model-free binding uses a dynamic endpoint and the test opens the site root
- **THEN** relative navigation resolves against the address reachable by the browser; no generated file, discovery, network controller or configured application request ID is needed
- **AND** selecting no web client does not launch a browser and an incompatible endpoint is rejected rather than inferred from a string

### Requirement: Provide browser and page values for a project

`tinfra/protocols` SHALL provide `web.launch`, which returns a disposable browser from a driver value, and a page opener that resolves relative navigation against a base URL and attaches the request log of its context. Disposing a page SHALL close its context.

#### Scenario: Relative navigation

- **WHEN** a page opened with a base URL navigates to `/users`
- **THEN** the driver receives the absolute URL formed from the base URL and the path

#### Scenario: Dispose a page

- **WHEN** a disposable page goes out of scope
- **THEN** its context is closed and its events stop

### Requirement: Verify drivers with a conformance suite

`tinfra/adapters` SHALL export the conformance suite `conformance.web`, which every driver must pass. The suite SHALL reject a driver that does not close idempotently, leaks events between contexts, or leaves resources after an aborted launch.

#### Scenario: A conforming driver passes

- **WHEN** the suite runs against a driver that honors the lifecycle and isolation rules
- **THEN** every check passes

#### Scenario: A violating driver is rejected

- **WHEN** the suite runs against a driver whose second `close` throws
- **THEN** the suite reports a failing check that names that rule

## ADDED Requirements

### Requirement: Keep navigation and recognition distinct

`open` SHALL start an independent session. `goto` SHALL navigate the current tab and retain the context. `at` SHALL wait for the already selected page identity without navigating, reloading or repeating an action. Each returns a view typed to the destination. Recognition SHALL check origin, route, supplied parameters and any declared identity marker, not infer business success from a URL.

#### Scenario: Recognize a single-page transition

- **WHEN** submitting login already navigates to the dashboard or changes the history state in the same document, and the test awaits `at('dashboard')`
- **THEN** the dashboard view becomes available once its identity matches, no second document request or submission is made and a stale login view cannot act on an unrelated control

#### Scenario: Retain authentication intentionally

- **WHEN** the dashboard navigates with `goto` to a declared profile and a second independent `open` visits that same profile
- **THEN** only the first retains the original context's authentication; a native tab explicitly opened within that context follows the SDK's sharing rules, not a new Tinfra session

#### Scenario: Cannot establish identity

- **WHEN** a marker is ambiguous, parameters do not match or no expected identity appears before the deadline
- **THEN** the test receives an actionable failure or cancellation, not a cast to the requested model or a corrective navigation

### Requirement: Require the parameters of every page a call may name

`open`, `goto` and `at` SHALL type the page name and its parameters together. A name typed as a union of pages SHALL be accepted only when the arguments suit that pairing, so a call cannot omit or mix parameters. The returned view SHALL stay that of the named page.

#### Scenario: A union of pages

- **WHEN** `open` receives a value typed `'home' | 'user'` and only `user` requires `id`
- **THEN** type checking fails with and without `id`, and it passes in each branch once the name is narrowed

### Requirement: Wait for the state, not another action

Portable locators SHALL resolve at use time, retain semantic preference and strict uniqueness, and wait for the applicable actionability conditions. `waitFor({ text, timeoutMs })` SHALL wait for the expected text, not just attachment. Managed waits SHALL inherit test cancellation and obey the earlier applicable deadline. Retrying observations SHALL NOT repeat a triggering click, form submission or mutation.

#### Scenario: Hydrate then re-render

- **WHEN** a text input starts disabled, becomes enabled, a click changes a greeting asynchronously and its DOM node is replaced
- **THEN** filling waits for editability, the button is activated once, and the text wait re-resolves the current element until the expected text appears

#### Scenario: Existing element never changes

- **WHEN** the old text remains or an inner locator has a longer timeout than the surrounding check
- **THEN** the outer deadline wins and reports the unmet condition without serially multiplying waits; ambiguous locators are not repaired by position

### Requirement: Observe one action as one or more HTTP operations

`page.observe(operation, action, options?)` SHALL arm before calling the action once. A nonempty named map SHALL use the same window and invocation, keep result types by key and take no `capture`. Only requests starting within the window may qualify. Full observation requires successful action completion, one attributable terminal exchange per slot and valid contract evidence. Metadata-only mode SHALL be explicit and never expose validated data.

#### Scenario: Three operations complete out of order

- **WHEN** one click creates an order, clears a cart and authorizes payment using fetch and XHR, returning cart 204, payment 200 and order 201 in that order
- **THEN** each named result retains its own status union and schema output, the empty response has no data value, and the application server counts exactly its three intended requests and no replays
- **AND** no listener or slot consumes evidence from a different page or a previous invocation

#### Scenario: Admission and closing boundary

- **WHEN** an old request finishes during the action, the action finishes before a new matching request starts, and another request starts after the observation is sealed
- **THEN** only the new in-window request qualifies; admission closes once the action has completed and every slot has its terminal exchange, before asynchronous validation, or earlier on failure, cancellation or deadline
- **AND** start means native request start, not arrival of asynchronous headers in the log; success proves neither future uniqueness nor causation by the action

#### Scenario: A second admissible candidate arrives

- **WHEN** two purchases on one page satisfy one slot before closure, even if only one returns the desired status
- **THEN** the observation rejects as ambiguous, never choosing by response order, expected status or payload validity
- **AND** distinct observable request criteria may separate candidates; identical slot selectors or already conflicting observers known before admission reject before a second callback runs

#### Scenario: A missing payment or failed action

- **WHEN** the action rejects after a response or a required slot never completes
- **THEN** preserve the action error or identify the missing slot at the deadline, reject the group without a partial success, release every observer and never resubmit a purchase

#### Scenario: The capture cannot be released

- **WHEN** releasing a capture fails, after a success or after another failure
- **THEN** the observation rejects and says so, and an earlier failure stays first and in `cause`

#### Scenario: A multipart request body

- **WHEN** an observation asks for the request body and the page sends multipart data
- **THEN** it fails, because the browser leaves the files out of what it reports

#### Scenario: Cancel a live window

- **WHEN** `options.signal` is already aborted, or it aborts or the page closes after dispatch
- **THEN** a pre-abort runs no callback; otherwise fail with the signal's reason or the closed page, with no ambient test or check signal involved, detach listeners and timers, release capture reservations and ignore late completions without claiming the application's in-flight write was undone

### Requirement: Select the origin of an observed operation

A request SHALL qualify only on the origin the page is on when the observation starts unless `match.origin` names another http(s) origin. A value with a path, query, fragment or credentials SHALL reject before the action. A map takes no `match`. Selector overlap SHALL consider the origin. A CORS preflight SHALL NOT qualify, and a response that CORS blocks is not a result.

#### Scenario: An API on another origin

- **WHEN** a page posts to another origin, plain or with credentials after a preflight, and `match.origin` names that origin
- **THEN** the actual exchange is observed and its preflight is not counted

#### Scenario: The page moved to another origin

- **WHEN** the page navigated away from the origin of its base URL before the observation
- **THEN** a request to the origin it is on now qualifies, for one operation and for a map

#### Scenario: A header the browser does not report

- **WHEN** `match.headers` names a header that the network stack adds later, such as `cookie` or `origin`
- **THEN** the observation rejects before the action, in every engine

#### Scenario: The request went elsewhere

- **WHEN** the deadline expires and a request with the wanted method and path went to another origin
- **THEN** the error names that origin and `match.origin`, never the request's path or query

#### Scenario: Two origins in one action

- **WHEN** an observation's action runs a second observation of the same page, with another `match.origin`, around the click
- **THEN** both succeed from one click, and the outer deadline covers the inner one
- **AND** two observations that one request could satisfy reject before the second action runs

### Requirement: Prove the page, exchange and hop without modifying traffic

An observer SHALL scope identity to the browser context, page or target, relevant frame, native request and redirect hop. Selection SHALL respect the browser-facing origin, method and contract path, plus explicit request criteria. Never require an application ID, inject a correlation header, disable cache, patch page APIs or use a replay to obtain evidence. Unable to prove attribution means no attributable success.

#### Scenario: Identical POSTs from two tabs

- **WHEN** identical POSTs in two tabs of one context finish in reverse order, also over two HTTP/2 streams on one connection
- **THEN** each tab receives only its own reply by native identity, or a clear evidence failure if the driver cannot distinguish the exchanges; socket, ordering and timing alone are not proof

#### Scenario: Redirect and preflight

- **WHEN** an OPTIONS preflight precedes a POST, or a redirect reuses a protocol request ID for a different URL
- **THEN** neither OPTIONS nor the destination's 200 satisfies the initiating operation; `capture: 'metadata'` reports the first hop's 3xx without exposing its link to the next hop, and a full observation of a redirect fails

#### Scenario: Supplement an already managed route

- **WHEN** an existing managed HTTP route can supply additional evidence for an independently observed browser exchange
- **THEN** require a unique one-to-one match on the correct hop and owner; only complete, safely available evidence may disambiguate, never a guessed order, an expired connection anchor or the desired result
- **AND** an identical request on another tab, incomplete coverage or a private server-side call cannot be silently attributed to the foreground page

#### Scenario: A private route is not transparent by definition

- **WHEN** a test uses a container endpoint, a proxy bypasses loopback, a tunnel only carries encrypted traffic or an intermediary changes the effective host
- **THEN** use the browser's contextual address, verify any claimed route and expose unsupported attribution; do not install trust, rewrite arbitrary URLs, silently interpose a proxy or treat a tunnel as a decoded exchange

### Requirement: Negotiate capture inside the adapter

The preferred Chromium strategy SHALL be passive CDP inside a supporting adapter, not a public dependency or a requirement on non-Chromium drivers. A driver SHALL declare support per body direction; no browser version is checked. Enabling one capability SHALL NOT imply support for discovery, another body direction, tracing or another engine. Known incompatibility SHALL reject before the action; loss of evidence at runtime SHALL reject without fallback or replay.

#### Scenario: Capability negotiation is not a version promise

- **WHEN** a caller requests complete body evidence on a combination without a proven bounded implementation
- **THEN** fail before clicking, even if a diagnostic prototype could retrieve bytes; an explicitly requested metadata-only observation can run when supported
- **AND** a Puppeteer adapter cannot claim CDP alongside BiDi, or Firefox or WebKit support, solely from Chromium results or SDK method presence

#### Scenario: Independent driver conformance

- **WHEN** a third-party engine implements the existing port and advertises a subset of optional capabilities
- **THEN** it can be supplied as a value without changes to the composition core; shared tests cover lifecycle, isolation, event identity, redaction, cancellation, portable actions, and each claimed capability and its failure cases

### Requirement: Enforce capture bounds throughout the lifetime of evidence

In addition to the canonical capture contract, the adapter SHALL bound each body per direction and a worker SHALL bound the body bytes its observations reserve, which also bounds how many read bodies at once. Metadata-only reads no body and reserves none. The reservation counts body bytes, not process memory. Limit tracked events and elapsed time. Reject on overflow or unproven completeness. A post-allocation cutoff, encoded length or RSS sample SHALL NOT establish a capture bound.

#### Scenario: A small compressed body expands beyond the limit

- **WHEN** a 556-byte gzip expands to 524298 bytes under a 65536-byte decoded limit, or the SDK can only materialize the entire response before applying a cap
- **THEN** the over-limit result is not validated; a driver unable to enforce the bound during collection must not advertise that capability, including for a single large chunk

#### Scenario: Default limits

- **WHEN** an observation sets no limit of its own
- **THEN** each request or response body is at most 1 MiB decoded, the observations of one worker reserve at most 8 MiB before their actions, and each ends after 30 seconds
- **AND** `timeoutMs` changes the deadline and `signal` cancels the observation

#### Scenario: Several small bodies exceed the worker budget

- **WHEN** tabs, tests and maps overlap on one worker, each body fits but the next reservation would breach the aggregate byte allowance
- **THEN** the affected observation fails explicitly without accepting a partial map, discarding unreported evidence or blocking unrelated application traffic; release reservations on success, failure and cancellation
- **AND** sharing one worker budget is tested before considering cross-worker coordination; no distributed allocator is a prerequisite

#### Scenario: Truncation or streaming

- **WHEN** a response ends early after a valid JSON prefix, history is dropped, an event stream stays open or a complete byte range cannot be proved
- **THEN** no prefix becomes validated data and missing bytes are not an empty body; a complete bounded finite chunked JSON response can still be validated

### Requirement: Separate assertion data from retained diagnostics

Only targeted, requested evidence SHALL be available to assertions within its scope. Default reports, logs and errors SHALL use allowlisted metadata and omit raw bodies, query values, tokens, cookies, credentials, personal values and uncontrolled application messages. Screenshots and traces SHALL require explicit selection, supported isolation, bounds and retention policy. The ordinary request log retains its canonical redaction and loss accounting.

#### Scenario: A secret in four locations

- **WHEN** a request contains a synthetic secret in a cookie, authorization, query and JSON response and a validation or assertion fails
- **THEN** the test can inspect authorized data in memory but no raw secret appears in default reports, trace attachments, logs or error serialization; temporary capture references are released

#### Scenario: Retain diagnostics only for a failing test

- **WHEN** a user opts into failure screenshots or retained traces and one of two concurrent tests fails
- **THEN** capture before teardown, discard the passing test's temporary evidence, keep only the permitted failing scope, and reject unsupported or non-isolatable capabilities instead of mixing traces
- **AND** a diagnostic capture failure cannot hide the primary failure or leak a browser
