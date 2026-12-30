# web-driver Specification

## Purpose

Drive a browser from Tinfra tests through a technology-neutral port, with isolated contexts, semantic locators and redacted evidence of what the browser actually sent. This describes the port, request log, launch values, conformance suite and built-in browser engines exported by `tinfra`. TINFRA-SPECIFICATION §6.3, §8.3 and §10.5 apply.

## Requirements

### Requirement: Launch and release browsers through a port

The system SHALL define a driver port that launches a browser, opens isolated contexts and pages, and releases them, without exposing a vendor API. Closing a browser or a context SHALL be idempotent, and aborting a launch SHALL release whatever the launch had acquired.

#### Scenario: Close twice

- **WHEN** a caller closes a browser or a context that is already closed
- **THEN** the second close completes without error and without side effects

#### Scenario: Abort during launch

- **WHEN** the abort signal fires while a driver is launching a browser
- **THEN** the launch rejects and no browser process or context remains open

#### Scenario: Release after a failed test

- **WHEN** a test fails after opening a browser and a page through a `using` scope
- **THEN** the page, its context and the browser are released when the scope ends

### Requirement: Isolate contexts

Each context SHALL have its own events and its own session state; closing a context SHALL close its pages and end its event stream.

#### Scenario: Events do not cross contexts

- **WHEN** two contexts of one browser each perform a request
- **THEN** each context observes only its own request

#### Scenario: Closing ends the stream

- **WHEN** a context is closed while a caller iterates its events
- **THEN** the iteration ends and no event is delivered afterwards

### Requirement: Locate elements semantically

The port SHALL locate elements only through a typed locator: role with an optional accessible name, label, test identifier or text, in that order of preference. It SHALL NOT accept a raw CSS or positional selector string.

#### Scenario: Locate by role and name

- **WHEN** a caller locates `{ by: 'role', role: 'button', name: 'New user' }`
- **THEN** the driver receives that locator unchanged and resolves it to the matching element

#### Scenario: A selector string does not compile

- **WHEN** a caller passes a CSS selector string where a locator is expected
- **THEN** type checking fails

### Requirement: Record redacted evidence of browser requests

A context SHALL record requests, responses, failures and page errors as sequenced `observed` events, redact `authorization`, `cookie`, `set-cookie` and `proxy-authorization` values, omit unrequested bodies, and count events dropped from its bounded buffer. Unavailable complete request or response headers SHALL be explicitly marked incomplete in both raw and redacted events; missing names SHALL NOT be treated as evidence of absence.

#### Scenario: A browser request is observed

- **WHEN** a page performs a `fetch` request that receives a response
- **THEN** the context exposes a request event and a response event with the same request identifier, method, URL and status, in sequence order

#### Scenario: Sensitive headers are redacted

- **WHEN** an observed request carries an `authorization` or `cookie` header and complete headers are available
- **THEN** the exposed event contains the header name but never its value

#### Scenario: Closing with request headers pending

- **WHEN** a request or response was observed but its complete headers remain unavailable when its context closes
- **THEN** the context delivers the event with the available headers marked incomplete and terminates without waiting indefinitely
- **AND** unavailable header names, including sensitive names, MAY be missing rather than inferred

#### Scenario: Independent requests continue

- **WHEN** one request's headers remain pending while another request completes
- **THEN** the completed request and response remain observable without waiting for the first request
- **AND** each request is recorded before its own response or failure even if independent requests are recorded in a different order

#### Scenario: Buffer overflow is reported

- **WHEN** more events arrive than the buffer holds
- **THEN** the oldest events are discarded and the dropped-event counter reports how many

### Requirement: Query observed requests

The request log SHALL return the observed requests that match a method, URL and resource kind, in sequence order, and SHALL return an empty result, not an error, when nothing matches.

#### Scenario: Find by method and URL

- **WHEN** a caller queries for `GET` requests whose URL matches a pattern
- **THEN** only the matching requests are returned, oldest first

#### Scenario: Nothing matches

- **WHEN** a caller queries for a request that was never made
- **THEN** the result is empty

### Requirement: Provide browser and page values for a project

`tinfra` SHALL provide a `launch` function that returns a disposable browser from a driver value, and a page opener that resolves relative navigation against a base URL and attaches the request log of its context. Disposing a page SHALL close its context.

#### Scenario: Relative navigation

- **WHEN** a page opened with a base URL navigates to `/users`
- **THEN** the driver receives the absolute URL formed from the base URL and the path

#### Scenario: Dispose a page

- **WHEN** a disposable page goes out of scope
- **THEN** its context is closed and its events stop

### Requirement: Verify drivers with a conformance suite

`tinfra` SHALL export a conformance suite that every driver must pass. The suite SHALL reject a driver that does not close idempotently, leaks events between contexts, or leaves resources after an aborted launch.

#### Scenario: A conforming driver passes

- **WHEN** the suite runs against a driver that honors the lifecycle and isolation rules
- **THEN** every check passes

#### Scenario: A violating driver is rejected

- **WHEN** the suite runs against a driver whose second `close` throws
- **THEN** the suite reports a failing check that names that rule

### Requirement: Keep browsers out of the minimal path

`tinfra` SHALL ship the JavaScript browser SDKs as dependencies but load only the SDK for the selected driver at launch. Installing or importing Tinfra, creating a driver value or running an unrelated capability SHALL NOT download a browser or start a process.

#### Scenario: Cold import

- **WHEN** a consumer imports `tinfra` and defines a browser driver without launching it
- **THEN** no browser SDK is executed, no browser files are downloaded and no browser process is started

### Requirement: Provide a Playwright driver value

`tinfra` SHALL provide a `playwright()` driver implementing the `WebDriver` port with native pages exposed as `unknown`. It SHALL resolve its packaged SDK without a separate user install. The default Chromium launch SHALL follow the browser provisioning requirement. Explicit Firefox or WebKit selections SHALL use the installed browser and SHALL NOT silently fall back to Chromium.

#### Scenario: Drive an installed browser

- **WHEN** a caller launches the Playwright driver and a compatible browser is already installed
- **THEN** it receives a browser whose contexts and pages implement the existing port

#### Scenario: Browser is absent

- **WHEN** the default Chromium browser is absent
- **THEN** the driver provisions a compatible revision under the launch contract

#### Scenario: Peer is absent

- **WHEN** the packaged Playwright SDK cannot be loaded despite being an installed dependency
- **THEN** launch reports the broken Tinfra installation rather than asking the caller to manage a separate peer

#### Scenario: A requested non-Chromium browser is absent

- **WHEN** a caller explicitly requests Firefox or WebKit and the selected browser is not available
- **THEN** launch reports that prerequisite without downloading Chromium or switching browser types

### Requirement: Map browser actions and observations to the port

The Playwright driver SHALL map navigation and all portable locator and element actions to browser behavior, preserve per-context request identities across request, response and failure events, and emit page errors through the context event stream. It SHALL honor the port's lifecycle, cancellation and isolation requirements. Browser observations SHALL pass through the existing redaction and bounded-log policy; server-side requests SHALL NOT be represented as browser observations.

#### Scenario: Semantic interactions on a real page

- **WHEN** a caller uses role and accessible name, label, test identifier or text to locate an element on a fixture page
- **THEN** the corresponding portable actions operate on the matching element and report failures according to the port

#### Scenario: Observed request and response

- **WHEN** a page sends a fetch or XHR request and receives a response
- **THEN** its context records correlated request and response events and the exposed log redacts sensitive headers

#### Scenario: Isolation and disposal

- **WHEN** two contexts use independent cookies and requests and one context closes
- **THEN** neither its session state nor its events appear in the other context, and its event stream terminates

### Requirement: Declare body capture capability

Each driver SHALL declare whether it supports bounded request and response body capture. If capture is requested for an unsupported direction, the system SHALL report that capability as unavailable explicitly rather than silently omit a body or present it as empty. A driver SHALL NOT claim bounded capture unless it can enforce the bound during collection, including transient buffers and queued events.

#### Scenario: An unsupported capture is requested

- **WHEN** a caller requests response body capture from a driver that does not support it
- **THEN** the system reports that response body capture is unavailable

#### Scenario: A capture loses its beginning

- **WHEN** an enabled capture cannot establish that the retained bytes begin at the start of the response
- **THEN** it reports the capture as incomplete and does not present the bytes as a valid prefix

#### Scenario: Body capture is disabled

- **WHEN** a caller does not request bodies
- **THEN** requests and responses remain observable without collecting their bodies

### Requirement: Verify real-page driver conformance

The shared driver conformance suite SHALL cover navigation, semantic locators and browser observation against a self-contained fixture in addition to lifecycle, cancellation and isolation. The Playwright implementation SHALL pass those checks in a dedicated CI job with explicitly installed browser binaries, independently of the browser-free fast verification path.

#### Scenario: Conforming engine runs the suite

- **WHEN** the suite exercises a Playwright driver against its real local fixture
- **THEN** all applicable lifecycle, isolation, navigation, locator and observation checks pass

#### Scenario: An engine violates a portable behavior

- **WHEN** an engine fails a real-page conformance rule
- **THEN** the suite reports the failing rule rather than silently skipping it

### Requirement: Provide a second engine for the shared browser port

`tinfra` SHALL provide a `puppeteer()` driver implementing the same `WebDriver` contract as the Playwright driver. Native pages SHALL remain `unknown`. Puppeteer SHALL resolve its packaged SDK only on launch. A default Chromium launch SHALL follow the browser provisioning requirement.

#### Scenario: Both engines serve the same consumer

- **WHEN** a caller supplies either driver to the same portable browser workflow
- **THEN** the workflow uses the same port for navigation, locators, observations and disposal without engine-specific code

#### Scenario: An unsupported browser is requested

- **WHEN** a caller requests Firefox, WebKit or another browser family the selected Puppeteer driver does not support
- **THEN** the driver rejects the request explicitly rather than selecting Chromium

#### Scenario: Puppeteer prerequisites are absent

- **WHEN** the default Chromium browser is absent or the packaged Puppeteer SDK cannot be resolved
- **THEN** it provisions Chromium if the installation is intact, or reports an actionable Tinfra installation error if the SDK is missing

### Requirement: Validate equivalent behavior across engines

The system SHALL run the same applicable driver conformance checks and real-page fixture for both engines. Semantic locators SHALL use computed accessible roles and names. Both drivers SHALL preserve isolation, event correlation, redaction and cancellation cleanup. Body capture SHALL follow the existing bounded-capability contract.

#### Scenario: Accessible matching differs between engines

- **WHEN** browser libraries calculate accessible names or resolve locators differently
- **THEN** matching results MAY differ across engines or browsers

#### Scenario: A semantic locator uses an implicit role

- **WHEN** the same fixture exposes an element with an implicit role and a computed accessible name
- **THEN** both engines resolve the portable role-and-name locator to that element

#### Scenario: A driver violates the shared contract

- **WHEN** either driver fails an applicable conformance check
- **THEN** the shared suite reports the failing rule and does not silently skip it

#### Scenario: Body capture is unavailable

- **WHEN** a caller requests bounded capture in a direction the selected engine cannot guarantee
- **THEN** the system rejects the request explicitly without presenting an incomplete capture as a valid prefix

### Requirement: Enumerate portable page discovery facts

The live-discovery web driver SHALL provide a bounded, cancellable way to enumerate same-page semantic element and link facts through the shared portable contract, without requiring the caller to use engine-specific native objects. Unsupported facts or limits SHALL be explicit. Both built-in engines SHALL pass the same discovery conformance cases using native browser behavior, including normal JavaScript and external resources, without restricting natural requests.

#### Scenario: Discover accessible page elements

- **WHEN** an observed page contains a supported accessible element and same-origin link
- **THEN** both engines report portable semantic facts and link destinations with enough evidence to identify their origin

#### Scenario: Incomplete enumeration

- **WHEN** an engine cannot enumerate a requested fact or a bound is reached
- **THEN** it reports the limitation or truncation rather than returning an apparently complete result

#### Scenario: Browser performs natural page requests

- **WHEN** an observed page runs JavaScript that sends a non-GET request and loads an external resource
- **THEN** both engines allow the browser to handle those requests normally and do not claim Tinfra blocked them
- **AND** Tinfra does not automatically click, fill or submit controls

#### Scenario: Both engines observe running SSR applications

- **WHEN** each engine observes running Next.js App Router and React Router Framework fixtures with explicit consent
- **THEN** it reports the semantic facts actually observed and any bounds or incomplete coverage, independently of the server framework

#### Scenario: Enumeration reaches its configured bound

- **WHEN** a page exceeds an element or link limit
- **THEN** both engines report truncation instead of presenting the enumeration as complete

### Requirement: Inject a typed web client into tests

The web integration SHALL provide a test-scoped, typed client through the Tinfra test context, without requiring test authors to import generated files. The client SHALL use the existing browser driver port, work with both Playwright and Puppeteer, and preserve per-test page isolation and disposal on success, failure and cancellation. The application service SHALL retain its configured lifecycle and fixed-port behavior.

#### Scenario: Exercise a declared page

- **WHEN** a test receives the web client and opens a declared page, fills and clicks declared elements, and reads another declared element
- **THEN** the operations use that page's generated semantic locators through the selected browser driver

#### Scenario: Independent tests

- **WHEN** two tests use the same application binding
- **THEN** their browser pages and contexts are isolated and released with their respective tests

#### Scenario: Page action fails

- **WHEN** navigation or an element action fails
- **THEN** the failure is reported and the test-scoped browser resources are released

### Requirement: Resolve automatic locators without guessing

Automatic locators SHALL use native browser semantics, omit ambiguous or unsupported candidates, avoid guessing or interaction, and pass shared engine conformance. Live observation requires an explicit request and existing-policy consent; a generation request is not consent.

#### Scenario: An accessible element has a unique semantic locator

- **WHEN** an observed page state exposes an element with a supported role and computed accessible name that uniquely identifies it in that state
- **THEN** the browser driver reports the portable role-and-name locator and its observed evidence, limited to that observed state and without promising it remains unique or unchanged later

#### Scenario: Multiple elements match the same semantic locator

- **WHEN** multiple elements on a page have the same candidate semantic locator
- **THEN** the driver omits that candidate from executable locators and reports the ambiguity without using position or interacting with the elements

#### Scenario: Native semantic capability is unavailable or inconclusive

- **WHEN** the selected browser engine cannot establish a supported semantic role, accessible name or label for a candidate
- **THEN** it reports the unsupported or opaque fact instead of deriving a locator from page structure or guessing

#### Scenario: Enumeration does not interact with the page

- **WHEN** automatic discovery enumerates page semantics and links
- **THEN** it does not click controls, fill or submit forms, and does not treat the absence of such interactions as preventing normal page JavaScript or browser requests

#### Scenario: Locator facts are not assertions

- **WHEN** a unique semantic locator is included in an automatically generated typed model
- **THEN** it is available without per-element acceptance as observed locator evidence only, not as an expected value, action outcome, or behavioral assertion

#### Scenario: Observation has not been requested or consented to

- **WHEN** live discovery has not been explicitly requested or the existing-policy consent has not been obtained
- **THEN** the driver does not launch a browser or navigate to a target

#### Scenario: Generation-before-test requests observation

- **WHEN** generation is requested as part of test execution and live observation is required
- **THEN** Tinfra presents the exact configured command, fixed port, bounds and risks and obtains consent before startup; non-interactive execution fails closed unless an existing approved allow policy applies. The generation flag alone is not consent, and no separate live option is required.

#### Scenario: Conformance covers drivers and selected engines

- **WHEN** shared discovery conformance runs
- **THEN** it has positive bounded-discovery cases for both Playwright and Puppeteer on supported Chromium and explicit unsupported-semantics cases for unvalidated engines; Firefox or WebKit is not reported as verified without passing evidence

#### Scenario: Discovery does not claim hard resource bounds

- **WHEN** a driver reports its navigation deadline and page, element, depth or link limits
- **THEN** Tinfra does not describe them as hard CPU or memory budgets, OS sandboxing or network containment

#### Scenario: Transient accessibility data is private

- **WHEN** Chromium discovery receives accessibility-tree data containing sensitive text
- **THEN** it filters the data in local controller memory immediately, retains only bounded semantic facts, and never logs, serializes, caches or persists the raw reply

#### Scenario: Live conformance proves cleanup across outcomes

- **WHEN** the Chromium conformance suite exercises Playwright and Puppeteer with success, deadline and cancellation cases
- **THEN** each observation uses and closes its own browser, does not interact with page controls, and leaves borrowed applications running

### Requirement: Negotiate bounded discovery by browser engine

Discovery capability SHALL be determined for the selected underlying browser engine, separately from the driver library. Support requires enforcing configured bounds and passing conformance. Unsupported engines SHALL be reported before model completion; Tinfra SHALL NOT substitute guessed locators, unbounded snapshots or another engine. This gate SHALL NOT disable ordinary browsing or browser tests.

#### Scenario: Both drivers pass bounded discovery on supported Chromium

- **WHEN** shared discovery conformance runs using Playwright and Puppeteer with supported Chromium
- **THEN** each driver demonstrates the configured bounds and semantic behavior against the same positive cases before Chromium discovery is declared supported

#### Scenario: Selected engine lacks validated bounded discovery

- **WHEN** discovery selects an engine whose implementation cannot enforce the bounds or has not passed discovery conformance
- **THEN** Tinfra reports bounded discovery as unsupported before claiming model completion, without guessing, taking an unbounded snapshot or silently substituting another engine; ordinary driver use remains available

#### Scenario: Firefox or WebKit support is not demonstrated

- **WHEN** a caller requests automatic discovery through Playwright on Firefox or WebKit without validated bounded-discovery conformance for that engine
- **THEN** discovery reports the selected engine as unsupported and makes no claim that its discovery behavior was verified

#### Scenario: Driver support does not imply engine support

- **WHEN** the same Playwright or Puppeteer driver is used with different underlying browser engines
- **THEN** Tinfra evaluates discovery capability for each selected engine rather than inferring it from the driver name

### Requirement: Discover stable test identifiers within observed pages

During explicitly requested and authorized bounded live discovery, the portable discovery contract SHALL expose non-empty `data-testid` values as observed locator candidates, including on elements without an accessible role or name. A candidate SHALL become executable only when its exact value uniquely identifies one element in the observed page state. Both built-in drivers SHALL implement the same portable behavior.

#### Scenario: An element has only a test identifier

- **WHEN** an observed element has a non-empty `data-testid` unique in that page state but no supported semantic role or name
- **THEN** discovery exposes a portable `testId` locator as observed evidence without guessing its content or behavior

#### Scenario: Semantic and test identifier locators coexist

- **WHEN** an element has both a unique supported role and accessible name and a unique `data-testid`
- **THEN** discovery prefers the semantic locator and does not create duplicate element identities for the two candidates

#### Scenario: An element has multiple supported unique locators

- **WHEN** an element has multiple supported unique locators
- **THEN** discovery applies the existing preference order: role/name, label, test identifier, then text

#### Scenario: One locator candidate is ambiguous

- **WHEN** a candidate locator is ambiguous but another supported candidate uniquely identifies the element
- **THEN** discovery may use the unique candidate and never substitutes a positional selector

#### Scenario: A test identifier is empty or duplicated

- **WHEN** `data-testid` is empty or the same exact value occurs on multiple elements in the observed page state
- **THEN** that test identifier is not emitted as an executable locator, and ambiguity is diagnosed without positional selection; another independently unique supported locator may still identify an element

#### Scenario: A test identifier contains selector metacharacters

- **WHEN** a unique identifier contains quotes, backslashes or other selector metacharacters
- **THEN** the portable locator resolves the exact attribute value through either driver without selector injection or changing the value

#### Scenario: Enumeration cannot establish uniqueness

- **WHEN** traversal or capture is truncated, unsupported or otherwise insufficient to establish uniqueness over the observed page state
- **THEN** discovery reports the affected coverage as incomplete and does not claim that an affected identifier is uniquely executable

#### Scenario: Shared conformance covers discovery

- **WHEN** discovery conformance runs for Playwright and Puppeteer on supported Chromium
- **THEN** the same cases cover unique, missing, empty, duplicate and escaped identifiers and semantic preference using browser behavior; unvalidated underlying engines remain unsupported for discovery rather than inheriting the driver's status

#### Scenario: Each underlying engine is evaluated independently

- **WHEN** discovery support is evaluated for a selected underlying browser engine
- **THEN** shared conformance validates that engine independently rather than inferring support from the driver

#### Scenario: Observation data and natural page behavior

- **WHEN** identifiers are captured
- **THEN** existing limits, cancellation, privacy and protected-value handling apply, no page or network bodies are captured, and discovery neither interacts with controls nor claims that normal page requests are blocked

### Requirement: Provision a compatible Chromium at launch

The built-in Chromium launches SHALL use a compatible local or cached browser, else fetch the vendor revision pinned for the selected SDK and platform. `PUPPETEER_EXECUTABLE_PATH` SHALL take precedence for Puppeteer. Provisioning SHALL occur only at launch, obey cancellation, give up after 120 seconds, run without elevated privileges, and never publish an incomplete download to the cache.

#### Scenario: First launch on a clean supported machine

- **WHEN** a caller launches default Chromium and no compatible executable or cached revision exists
- **THEN** Tinfra obtains the pinned revision without an extra install command and launches it

#### Scenario: Warm launch or explicit executable without network

- **WHEN** a complete compatible cached revision is present, or `PUPPETEER_EXECUTABLE_PATH` names an executable for Puppeteer
- **THEN** launch uses it without contacting the download source

#### Scenario: Invalid explicit executable

- **WHEN** `PUPPETEER_EXECUTABLE_PATH` does not name an executable file
- **THEN** the Puppeteer launch reports the bad path without downloading a replacement

#### Scenario: Unavailable browser or platform

- **WHEN** a pinned revision cannot be installed because the network is unavailable, the platform is unsupported or required OS libraries are missing
- **THEN** launch reports the affected browser, prerequisite and recovery path without modifying the operating system

#### Scenario: Interrupted or concurrent provisioning

- **WHEN** a download is cancelled, fails, or several sessions ask for the same revision simultaneously
- **THEN** no session executes a partial download, and a later launch can use a complete compatible revision or provision it again
