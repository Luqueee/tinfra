# Proposed 1.0 delta: HTTP resilience ([D02, D07–D08, P07–P08](../../plan.md), TINFRA-SPECIFICATION §§1.3, 7–8, 11)

## MODIFIED Requirements

### Requirement: Stand between an application and its HTTP services

`network(options)` SHALL declare synchronously without I/O. Acquisition SHALL open one local HTTP address per named upstream, exposed in `url` and as typed symbolic outputs. An upstream MAY be an address, a project reference or a Request-to-Response function. Self-contained networks SHALL use the same acquisition engine without requiring a project or runner.

#### Scenario: A running service

- **WHEN** the declared `bank` target is `http://127.0.0.1:4001` and an application sends `POST /charges?x=1` to its acquired `net.url.bank`
- **THEN** the real service receives that method, path, query and body and its response is returned, with no listener opened merely by declaration

#### Scenario: An application that already has its address

- **WHEN** `ports` assigns `bank` to 4101 and the caller explicitly configures `host: '0.0.0.0'`
- **THEN** the data proxy listens on that port and interface; absent these options it uses a free port on `127.0.0.1`, and the run coordinator remains loopback-only independently of this setting

#### Scenario: Wire the proxy into the dependency graph

- **WHEN** `network` takes `ref(billing, 'url')` and Checkout receives `ref(net, 'billing')`
- **THEN** Billing is ready before the proxy, Checkout uses the proxy address rather than the real address, and each test gets its own local controller by default, without `fresh` or a serialized object from the host

### Requirement: Forward calls unchanged

Outside a broken call, the network SHALL pass on the method, path, query, end-to-end headers and body of each call, and SHALL return the status, end-to-end headers and body of the service. Both bodies SHALL be forwarded as they arrive, at the pace of the slower side, without first collecting a whole body. When one side leaves, the other SHALL be told.

#### Scenario: A service played by a function

- **WHEN** `services.bank` is `() => Response.json({ paid: true })`
- **THEN** a call to `net.url.bank` receives that response and no other process is needed
- **AND** the `url` of the `Request` starts with `net.url.bank`, so that the function can build links to itself

#### Scenario: The real service is down

- **WHEN** the application calls `net.url.bank` and nothing answers at the address of `bank`
- **THEN** the connection of the application is closed without a response, and the network stays usable

#### Scenario: A large transfer with a slow reader

- **WHEN** a large body crosses the network and its receiver reads slowly
- **THEN** the sender is slowed down and the proxy holds only bounded chunks; this does not promise a fixed process memory, which the runtime's collector also decides

#### Scenario: An open event stream

- **WHEN** a service sends one server-sent event and keeps the response open
- **THEN** the application receives that event without waiting for the end

#### Scenario: The application leaves early

- **WHEN** the application cancels a download or abandons an upload
- **THEN** the service sees the call end, and an abandoned upload may have reached it in part, as without a proxy
- **AND** a service played by a function sees `request.signal` abort, also when it already replied and was still reading the upload

#### Scenario: Trailers

- **WHEN** the application or the service ends its body with trailers
- **THEN** the other side receives them

#### Scenario: What the network does not carry

- **WHEN** the application asks for an upgrade, a tunnel or HTTP/2, or sends a malformed request or headers that are too large
- **THEN** it gets 501, 400 or 431 and the service receives nothing
- **AND** the report of `survives`, and its `scenario_failed` error, name the service and a fixed protocol name after "refused, not carried", never a header value

### Requirement: Refuse a network that would mislead or reach too far

The proposed network SHALL retain `invalid_network` diagnostics for non-HTTP(S), credential-bearing or non-loopback direct upstream addresses, unknown fixed-port names and listener startup failures. It SHALL name the affected service without secrets and leave no opened address behind. The existing direct-host allowlist is `localhost`, `127.0.0.1` and `[::1]`; an explicitly authored function remains an application action, not an implicit authorization to attack another target.

#### Scenario: A remote address

- **WHEN** a declared or resolved direct upstream is `https://api.bank.example`
- **THEN** the network fails before forwarding traffic, with `invalid_network` naming the service

#### Scenario: A port already in use

- **WHEN** the second listener cannot acquire its port
- **THEN** acquisition rejects with `invalid_network` and closes the first listener

### Requirement: Close the network

The acquired network SHALL retain idempotent `close()` and async disposal. Closing SHALL interrupt active injections, end owned connections and free every port. A managed owner SHALL perform the same cleanup after failure or cancellation.

#### Scenario: The test ends

- **WHEN** standalone disposal or managed scope exit runs after success or failure
- **THEN** every listener is released once, including when `close()` was already requested

#### Scenario: Close while a scenario runs

- **WHEN** the controller closes during exploration
- **THEN** the check stops scheduling work, reports interruption and leaves no live injector or port

### Requirement: Describe a scenario with what happens and what must be true

`check.resilience` SHALL own fault exploration. It SHALL accept `run`, `verify`, a fault selection, optional preparation and observation, and the common case controls. `http.faults(net)` SHALL describe HTTP injection over an already acquired network. A check SHALL NOT require moving business assertions into the proxy. The controller SHALL NOT expose a parallel `survives` entry.

#### Scenario: Something must exist before

- **WHEN** `given` creates an account using the same network that `run` will exercise
- **THEN** setup is not disrupted or recorded as an injection target, and `run`, `read` and `verify` receive the prepared data

### Requirement: Check the scenario before breaking anything

Resilience SHALL run a healthy reference per requested input or named case before injecting failures into it. When the reference action or `given` fails, the check SHALL reject with a `TinfraError` coded `scenario_failed` that names the case and stage and keeps the original cause. A failure returned by Fetch or a typed client SHALL NOT pass because its promise resolved. A failed reference SHALL be told apart from a failed recovery.

#### Scenario: The scenario does not work yet

- **WHEN** the healthy action or its assertion fails
- **THEN** no fault is attributed to that failure and the diagnostic identifies the case and failing stage

#### Scenario: A healthy control fails its invariant

- **WHEN** the healthy action succeeds but its `verify` returns `false` or resolves to `false`
- **THEN** the check fails with the control and assertion identified, before injection, without polling `verify` or resending the operation

#### Scenario: A typed client that does not throw

- **WHEN** `createOrder.result` returns a declared 400 because the key is missing on the healthy reference
- **THEN** the check reports the invalid baseline instead of claiming to have tested a lost invoice reply

### Requirement: Fail when the application does not use the network

A requested injection SHALL require evidence that the target was exercised. Missing routing, unsupported capabilities and a selector that never matched SHALL NOT be reported as successful resilience. A valid plan missing mandatory coverage SHALL be incomplete unless an independent violation already failed it.

#### Scenario: The application keeps the real address

- **WHEN** the application bypasses the selected proxy
- **THEN** Tinfra reports the unused route and the expected proxy endpoint name instead of a green result

#### Scenario: An application that calls no other service

- **WHEN** the user wants only to repeat the same operation
- **THEN** `check.idempotency` runs without a network; a resilience request for an unobserved dependency is not silently converted to that check

### Requirement: Try two clients at once

Concurrent repetition of one intent SHALL belong to `check.idempotency`, not run automatically in every resilience scenario. Both clients SHALL keep the same key and data; matching calls on an isolated proxy may be held for a bounded time. `verify` SHALL hold. A client crash SHALL NOT be hidden by a correct final row count. There is no `allowCrashes`; a fault excuses only what `Excuse a crash only when a fault explains it` in behavior-checks allows.

#### Scenario: A repeated purchase

- **WHEN** two clients submit a purchase with one key and an explicitly selected reply loss
- **THEN** both observations are available to compare with the persisted effect, and a client is not resent just because both responses failed
- **AND** if one answers 502, the check cannot pass without proof that the lost reply was its own, as `Attribute a fault before it excuses a concurrent submission` in behavior-checks says

#### Scenario: One of two clients crashes

- **WHEN** no fault is selected, the application answers 500 to the second concurrent client and `verify` holds
- **THEN** the check fails and names the concurrent mode, while an application that answers 409 is judged by `verify`

#### Scenario: What a crash is

- **WHEN** `run` ends in a crash as `Classify the outcome of an operation` in behavior-checks defines it, also on an authorized retry
- **THEN** that client crashed; a thrown value without protocol evidence, a bare `TypeError` included, is reported as itself and never counted as a refusal, and a refused or lost connection that no fault cut itself makes `check.idempotency` reject and name its code

#### Scenario: A crash and a failed check

- **WHEN** a client crashes and `verify` fails
- **THEN** the report says what `verify` said; when only the crash is wrong, it says not to crash and offers no option to accept it

#### Scenario: A crash that is expected

- **WHEN** an application answers 500 by design and `verify` holds
- **THEN** every mode fails, with or without a fault, because no `allowCrashes` exempts it, unless the author's `run` turns that 500 into `new Response(null, { status: 409 })`

#### Scenario: A service is unreachable

- **WHEN** the application answers 503 because `check.resilience` made the call to its service `unreachable`, and an explicit `retryOnce` replay leaves the state that `verify` expects
- **THEN** the attempt passes

### Requirement: Break one call at a time

Automatic HTTP exploration SHALL observe HTTP/1.1 calls and exercise one applicable disruption at a time: `unreachable` before forwarding, `loseReply` after forwarding, or `respond` with 503 without forwarding. Automatic reply loss SHALL exclude GET, HEAD and OPTIONS. `loseReply` SHALL be decided on the response headers and count only once the service finishes its response. Discovery SHALL NOT imply faults within a stream, gRPC or TCP.

#### Scenario: The reply of a charge is lost

- **WHEN** the proxy forwards a matching POST, receives the required upstream 201 and suppresses that response
- **THEN** the upstream operation ran, the caller receives no upstream response, and the evidence records the operation and actual upstream status, not merely the planned failure

#### Scenario: The service gives no reply to lose

- **WHEN** `survives` plans `reply lost` for a call and the service cannot be reached or fails before replying
- **THEN** the attempt does not count as broken by the fault, and the report does not say that the service did the work

#### Scenario: Select a particular response

- **WHEN** a request matches the path but the upstream returns 400 instead of a required 201
- **THEN** that response is not consumed as the targeted loss and no qualifying match means the requested injection was not exercised

#### Scenario: The response never ends

- **WHEN** a matching response is cut for the caller but the service has not finished it at the deadline, as with an endless event stream
- **THEN** the injection is reported as unconfirmed and the check is `incomplete`, not passed

### Requirement: Retry as the same client

No retry is implicit. Each submission SHALL record its duration, response or transport error and optional awaited `read` before another submission. Only an explicit `retryOnce(attempt)` returning true MAY authorize one replay of the same retry-safe intent, `id` and `data` within budget. The predicate SHALL receive the first eligible history entry, not a bare result. No service-internal retries are inferred.

#### Scenario: The application recovers

- **WHEN** Billing created invoice 17, Checkout returned 502 after the reply was lost, and the policy permits one retry
- **THEN** the first observation can show invoice 17 and no order before resubmission; a final 201 can be checked against the same invoice and exactly one order
- **AND** a different invoice, unexpected additional row or wrong client status fails the corresponding assertion

#### Scenario: No retry was requested

- **WHEN** `run` returns an unsuccessful response and no retry policy exists
- **THEN** it is observed once, never converted into an implicit second write, and a missing expected recovery fails verification

#### Scenario: A transport failure exhausts the retry

- **WHEN** a confirmed connection refusal triggers an authorized retry and the second attempt ends without a response
- **THEN** the check fails with both attempts and their observation evidence, submits nothing further and never passes a synthetic result to `verify`

### Requirement: Know which call is which

Automatic exploration SHALL identify calls by service, method, generalized path and occurrence within the scenario. It SHALL attribute them with `when` or an exclusive route, not by searching bodies for earlier scenario IDs. Deduplicated coverage SHALL identify the earlier case, not inflate the pass count. Explicitly selected targets require their own evidence.

#### Scenario: Two variants make the same call

- **WHEN** named cases reach the same discovered call and exploration avoids repeating that target
- **THEN** the second entry names the earlier coverage and is not reported as another successful injection

#### Scenario: The call does not happen again

- **WHEN** a cached lookup never traverses the proxy during its requested fault case
- **THEN** it is reported as missed with its selector and cannot satisfy required coverage

### Requirement: Demand recovery when a retry is declared

Declaring `retryOnce` SHALL demand an accepted answer from the last attempt of each faulted scenario. Otherwise the check SHALL fail with `not_recovered` and that answer, even if the predicate never allowed the replay, a fault excuses the answer or `verify` holds. A result of unknown status is left to `verify`. Without `retryOnce` a pass means that the application failed safely, not that it recovered. `attempts` in `verify` SHALL tell whether the replay happened.

#### Scenario: The replay is refused

- **WHEN** a purchase loses its reply and answers 502, the replay answers 409, and one invoice exists
- **THEN** the check fails as not recovered although `verify` holds

#### Scenario: The replay crashes

- **WHEN** the replay answers 500 and one invoice exists
- **THEN** the check fails once for that crash, without a second violation for the same answer

#### Scenario: The predicate never matches

- **WHEN** the application answers 503 and `retryOnce` only accepts 502
- **THEN** nothing is sent again, and the check fails as not recovered

#### Scenario: The fault never stops

- **WHEN** an `always()` fault makes both attempts answer 502
- **THEN** the fault explains both answers, and the check still fails as not recovered

#### Scenario: No retry is declared

- **WHEN** a fault explains the only answer, 502, and `verify` holds
- **THEN** the check passes, which proves a safe failure and no recovery

### Requirement: Give the application time to recover

The proposed recovery check SHALL distinguish bounded transport coordination from retrying a user assertion. It SHALL NOT silently poll every `verify` or infer success from a quiet proxy. The user MAY explicitly wait through `check.eventually` in an observation or verification. A losing response SHALL NOT trigger a hidden client retry or an unbounded wait for background work.

#### Scenario: A background worker finishes later

- **WHEN** the author opts into eventual verification of a delayed side effect
- **THEN** observations repeat within the requested bound, not the purchase itself

#### Scenario: A worker repeats a call whose reply was lost

- **WHEN** the author requires a stable invoice count and a second invoice appears inside the observation window
- **THEN** the earlier successful sample alone cannot pass the assertion

### Requirement: Try small changes to the example

Resilience SHALL treat `input` as one supplied input and `cases` as named inputs. Only explicit `vary` SHALL generate additional candidates, bounded by `vary.count` and the shared budget. The existing plain-data strategy SHALL change one value at a time, keep its JSON type, rotate fields and prefer edge values before random ones. The same input and `vary.seed` SHALL produce the same candidates. They SHALL run after the planned faults.

#### Scenario: A total nobody thought of

- **WHEN** variation is enabled and an accepted zero total violates the supplied invariant
- **THEN** the safe report identifies the changed field, case and failing assertion

#### Scenario: Repeat the same changes

- **WHEN** the same seed, input and strategy are used again
- **THEN** the same candidates are produced in the same order within the budget

#### Scenario: Only named data

- **WHEN** `input` or `cases` is supplied without `vary`, or its count is zero
- **THEN** no additional data mutations are generated

### Requirement: Follow what a small change reveals

For an explicitly varied case the check SHALL stop exploring a field after its first broken change. With faults found by discovery, a call first seen in an accepted change SHALL also be broken once per applicable fault with that change's data, within the limits; one that did not run SHALL be listed and make the check `incomplete`. With a fault the author chose, only that fault SHALL be applied to each accepted change. It SHALL NOT multiply the fault catalog by every input.

#### Scenario: A field that is already broken

- **WHEN** a changed total exposes a violation
- **THEN** additional candidates for that field are not reported as passes and eligible other fields can still be explored

#### Scenario: A change that takes another path

- **WHEN** an accepted change reveals a previously unseen call and the faults come from discovery
- **THEN** that call is broken once per applicable fault with the data of the change, without resetting the budget, or the check is `incomplete` and names it

### Requirement: Tell refused data from broken behavior

A generated input that the application refuses SHALL be told apart from an accepted one that breaks the invariant, a crash and an invalid test. Schema failures and arbitrary thrown errors SHALL NOT count as refusals. An unbroken change whose client crashed SHALL be broken. After refusals the check SHALL run the original case once more, keeping budget for it, and report if it is now refused; a control it cannot run makes the check `incomplete`.

#### Scenario: Validation works

- **WHEN** the service rejects a generated invalid input with a declared validation response
- **THEN** the report distinguishes refused input from verified behavior

#### Scenario: The application crashes

- **WHEN** a generated value triggers an unexpected 500
- **THEN** the report records a failure even if no duplicate exists

#### Scenario: The attempts used something up

- **WHEN** changes were refused and the control of the original case no longer works
- **THEN** the report identifies the exhausted control instead of silently counting the remaining cases as healthy

#### Scenario: A small change crashes and crashes are allowed

- **WHEN** `run` throws `HttpStatusError` with status 500 for a generated `total: 0`, in an application where that crash is expected
- **THEN** the change is broken, because there is no `allowCrashes` to set

### Requirement: Report what broke in the words of the test

The report SHALL identify counts by outcome, selected and observed fault, service, operation, occurrence, client outcomes, retries, safe assertion differences and the seed when used. It SHALL distinguish refused, deduplicated, missed and interrupted work from successful injections.

#### Scenario: Two causes with the same consequence

- **WHEN** two different injected calls produce the same client outcome and failed assertion
- **THEN** the text can group the explanation while preserving both causes and their individual records

### Requirement: Fail the test when something broke

`check.resilience` SHALL resolve to a report on a pass and reject with `CheckError` for a failed or incomplete verdict. Configuration errors, cancellation and release failures remain distinct. The report SHALL point to the user's check and keep injected conditions distinct from observed client errors and failed invariants. The trace of any `TinfraError` it rejects with, except `signal.reason`, SHALL start where `check.resilience` was called.

#### Scenario: Any test runner

- **WHEN** a check detects a duplicated invoice in Vitest, `node:test` or `bun:test`
- **THEN** that test fails with the selected call, what the client saw, the verification failure and the line of the test, without requiring the author to inspect a boolean

### Requirement: Run one cancellable scenario at a time

A mutable network controller SHALL have one exclusive active owner. A conflicting activation SHALL fail with `network_busy` rather than contaminating another test. Checks SHALL honor cancellation, release held calls, restore injected behavior and leave an open network reusable after normal teardown.

#### Scenario: Two scenarios at once

- **WHEN** a second check or manual injection tries to control the same active proxy
- **THEN** it does not execute its action or change the first check's traffic

#### Scenario: The runner cancels the test

- **WHEN** the signal aborts while traffic is held
- **THEN** no later attempt starts, the check rejects with the cancellation reason and the injector releases its work

## ADDED Requirements

### Requirement: Preserve the intercepted route across execution environments

A `network` reference SHALL give every consumer the address of its data proxy, never the upstream, without replacing strings in URLs. Processes and `network: 'host'` containers reach it on loopback; there is no bridge or tunnel. A bridged container that would receive a loopback address of another resource through a reference SHALL fail before it starts with `unreachable_address`, naming both bindings and the variable. Raw upstream restrictions and the coordinator boundary remain in force.

#### Scenario: Run one unchanged resilience test in all four topologies

- **WHEN** the same test body, selector, idempotency-key policy and SQL assertions run with Checkout and Billing as process/process, process/container, container/process and container/container respectively, each container that consumes another resource with `network: 'host'`
- **THEN** only infrastructure configuration differs; all four observe a healthy control, an actual upstream `POST /invoices` 201 dropped once, Checkout's 502, one committed invoice and no order before replay, and a 201 on the same key with the same invoice and exactly one order
- **AND** these are exact effects relative to each case's complete baseline on the test copy, not counts restricted to its key; a skip, traffic bypassing the proxy or an absent injection does not satisfy this matrix

#### Scenario: Check the entire Go checkout fixture

- **WHEN** an independent test starts from empty invoices and orders and loses the Billing reply, retries, repeats the same purchase and finally changes its amount on the same key
- **THEN** the first 502 leaves exactly one invoice for the original key and amount and no order, the two 201 responses agree on both IDs and the 409 leaves exactly that invoice and its one matching order
- **AND** independent, unfiltered reads fail the invariant for an unlinked extra invoice, a second order, a replaced ID, an altered amount or an extra write under any other key, even if an inner join would return the expected pair

#### Scenario: Do not hide a second write behind an earlier control

- **WHEN** the healthy and injected cases share the test copy and a faulty variant also writes an invoice under an unexpected key before replay or an extra order during replay
- **THEN** comparison with both full tables captured before that case detects either addition, and a removed or mutated control row also fails; the expected invoice must survive replay with its original ID
- **AND** an overlapping unrelated writer cannot be ignored by filtering on the intended key; the fixture must separate ownership or withhold a passing verdict

#### Scenario: Concurrent fault isolation in every topology

- **WHEN** two tests on separate workers overlap their injection windows in each of the four combinations, with the same upstream selector but distinct private copies, networks and keys
- **THEN** each observes exactly its own one-shot disruption and recovery, and a simultaneous control without an injection is unaffected
- **AND** closing or cancelling one activation does not disarm, consume or redirect another; there is no leaked listener, tunnel or mutable controller after scope exit

#### Scenario: Keep control and data traffic separate

- **WHEN** a consumer in a container with `network: 'host'` calls a worker-local proxy
- **THEN** it receives the data endpoint only; the worker controls `http.faults(net)` locally, and neither the coordinator's endpoint nor its token is exposed to application containers
- **AND** the run host shares only authorized serializable descriptions, not an active injector or client

#### Scenario: A bridged container would receive a host address

- **WHEN** the environment of a bridged container holds, through `ref` or `template`, a loopback address that is an output of another resource, also of another bridged container
- **THEN** the run fails before that container starts, and the error proposes `network: 'host'`
- **AND** a literal the user wrote, such as the public address of the container itself, and `template` with a literal host and a referenced port are passed on unchanged

#### Scenario: No secure path exists

- **WHEN** a requested topology cannot route to the scoped proxy or upstream under current network and TLS restrictions
- **THEN** planning rejects it before starting the affected workload rather than widening a listener to `0.0.0.0`, rewriting a raw loopback URL, bypassing TLS, using the real service or sharing another test's route

### Requirement: Activate a concrete fault around an ordinary action

A concrete HTTP fault SHALL require either `once()` or `always()` before use. `during(fn)` SHALL arm it before invoking `fn`, await the action, stop admitting matches on exit and settle or cancel pending injections within a bound. It SHALL restore routing on success, failure and cancellation, preserving result or failure and cleanup evidence. Unsupported actions SHALL NOT start. A required injection with no match cannot pass.

#### Scenario: Frequency is explicit and independent of duration

- **WHEN** a caller supplies a bare HTTP selector, chains two frequencies, or uses a per-response frequency with a byte-stream-only adapter
- **THEN** typing or capability validation rejects the selection before running the action; automatic discovery remains a plan of individual disruptions, not a bare selector

#### Scenario: Consume one qualifying response atomically

- **WHEN** a `loseReply` selector requires status 201, sees a 400 and then two concurrent matching 201 replies inside `once().during(fn)`
- **THEN** the 400 passes through, exactly one qualifying reply is suppressed and the other passes; using the same inert definition in a later activation gets a fresh allowance

#### Scenario: Keep one activation across retries

- **WHEN** a scenario runs its action and one authorized retry through the same matching route
- **THEN** a consumed `once()` does not fire again, `always()` affects every eligible match including the retry, and a fresh scenario rearms the value
- **AND** setup, `read` and verification traffic neither consume nor suffer the injection; an adapter that cannot isolate the required observations must not claim valid coverage

#### Scenario: Exit with work in flight

- **WHEN** an action returns, rejects or is cancelled with a delayed injection outstanding
- **THEN** later requests are not intercepted, outstanding work is bounded and any failure restoring routing is reported alongside the action outcome; the controller is not advertised as reusable before restoration

#### Scenario: Use a precise fault without a campaign

- **WHEN** an author wraps one submission in a targeted loss and performs a retry after `during` settles
- **THEN** the second submission is not targeted and the intervening database state can be checked with ordinary assertions

#### Scenario: The requested fault is not a TCP capability

- **WHEN** a byte-stream-only adapter is asked to drop exactly one identified HTTP 201 reply
- **THEN** typing or capability validation rejects the request before execution rather than substituting a generic socket reset

### Requirement: Target one operation without guessing

A targeted fault SHALL select either an operation or a method and path template, not both, and name the service when several match. `when` on the request or a route no other scenario uses SHALL tie it to its scenario. Otherwise nothing SHALL be injected and the check SHALL be `incomplete`, never decided by turn, silence, promise order or socket. A route that cannot be restored SHALL be withdrawn and reported.

#### Scenario: Select the request by its own data

- **WHEN** a late call from an earlier scenario and the current call share a route, and `when` compares the request's key with the scenario's `id`
- **THEN** the late call passes unchanged and only the current call receives the fault, without restarting the application

#### Scenario: Reuse a route without `when`

- **WHEN** a fault without `when` is armed on a route that an earlier scenario, including the healthy control, already used
- **THEN** nothing is injected and the check is `incomplete`, with a message that asks for `when` or an exclusive route

#### Scenario: `when` cannot decide

- **WHEN** `when` throws, or reads the body of a request over 1 MiB, the limit of the copy kept while it is forwarded
- **THEN** nothing is injected and the check is `incomplete`; a fault that acts before forwarding holds the call only until `when` decides, within the same bound

#### Scenario: Two calls carry the same data

- **WHEN** two calls of one scenario both satisfy `when`
- **THEN** the report counts both matches and does not claim to know which action sent each one

#### Scenario: Ambiguous selection

- **WHEN** a selector matches more than one service, gives two selectors or cannot be tied to the current activation
- **THEN** no fault is applied by guess and the check cannot pass

#### Scenario: Restoration fails

- **WHEN** routing cannot be restored after an activation
- **THEN** further activations of that route are refused and the failure is listed with cleanup, beside the action's outcome

### Requirement: Refuse protocols the proxy cannot carry

The 1.0 data proxy SHALL carry HTTP/1.1 requests and responses only. It SHALL refuse WebSocket, any other upgrade and HTTP/2 with an error that names the service and the protocol. It SHALL NOT forward them without fault support or count them as coverage.

#### Scenario: Open a WebSocket through the network

- **WHEN** the application sends a WebSocket handshake to `net.url.bank`
- **THEN** the proxy answers with an HTTP error, the service receives nothing, and the network's report names `bank` and `websocket`

#### Scenario: Speak HTTP/2 to the proxy

- **WHEN** a client starts an HTTP/2 connection to the proxy without negotiation
- **THEN** the connection is closed and recorded as refused HTTP/2, and HTTP/1.1 calls continue to work

### Requirement: Distinguish responses from transport errors before retry

A retry decision SHALL receive a discriminated `response` with its original typed result or `transport` with adapter-confirmed error code, cause and known phase. Confirmed per-call timeouts, refused or lost connections and DNS errors are transport evidence, not proof a write failed. Of gRPC calls only their own expired deadline is `transport`. A bare `TypeError` SHALL NOT establish a network failure. Other errors and cancellation SHALL NOT enter this policy.

#### Scenario: The observed hop determines the evidence

- **WHEN** Checkout returns a declared 502 after a Billing disruption, or the test's own connection to Checkout is refused
- **THEN** the former exposes `attempt.result.status` as 502 and the latter `attempt.error.code` as `connection_refused`; TypeScript requires narrowing before accessing the other branch

#### Scenario: Keep what the adapter knows about an HTTP failure

- **WHEN** the adapter observes a DNS failure, a refused connection or a connection lost before any response
- **THEN** the retry decision can read `error.phase` as `dns`, `connect` or `before_response` respectively, together with the original cause; no phase promises that the server did not commit a write
- **AND** if the operation times out while validating the request before calling the transport, `retryOnce` is not consulted

#### Scenario: Operation timeout versus cancellation

- **WHEN** a per-call transport deadline expires while the test and budget remain live
- **THEN** the policy can inspect `timeout`; a user or test abort, or exhaustion of the exploration budget, instead stops further submissions without consulting the policy or issuing a pending retry

#### Scenario: Fail closed on application and programming errors

- **WHEN** a callback throws an unclassified `TypeError`, an assertion fails, or a request or response violates its schema
- **THEN** the original error is reported without invoking `retryOnce`, replaying the write or marking it as a valid application refusal

#### Scenario: Preserve native RPC status

- **WHEN** a unary RPC ends `UNAVAILABLE`, sent by the server or made by the client's transport
- **THEN** the policy sees `response` with that status and metadata, not an invented HTTP response or socket diagnosis; local cancellation never authorizes a retry
- **AND** with no fault that explains it the check fails, whatever the replay returns
