# Specification Delta

## Purpose

Define the proposed shared vocabulary, repeated-operation and eventual assertions, and evidence bounds of the checks capability (D07–D08). The [plan](../../plan.md) records conceptual approval of P07–P09 and of the error, authorization and limit decisions stated here, not permission to implement. The network-survival and concurrent-operations deltas own injection and comparison. TINFRA-SPECIFICATION §§1.3, 7–8, 11 and ADR 0029 limit the claims and scope of these checks.

## ADDED Requirements

### Requirement: Select one property to test

`check` SHALL expose independent Promise-based `idempotency`, `resilience`, `concurrency` and `eventually` operations. Scenarios SHALL be ordinary typed objects or, for eventual checks, an assertion and options. A runner, project, mutable global registry and empty network SHALL NOT be prerequisites. There SHALL be no implicit nesting of whole exploration campaigns.

#### Scenario: Check an existing function without infrastructure

- **WHEN** a caller supplies a purchase function and a verification of its persistent effects
- **THEN** idempotency can be checked without opening a socket, starting a runner or generating input mutations

#### Scenario: Reuse an operation and a reader

- **WHEN** one `{ run, read }` definition is passed to idempotency and to resilience with an explicit fault plan
- **THEN** both preserve the operation's and reader's inferred asynchronous return types, and neither starts the other's exploration

### Requirement: Scope observations to one scenario

Each scenario SHALL start with a fresh `id`, `input` and cancellation signal. Optional `given` runs before injection; its awaited result becomes `data` for execution and observation. Repetitions and retries SHALL reuse that identity and data, never another scenario's observations. This does not isolate application storage. A caller checking for unexpected writes SHALL observe the entire relevant state, not only rows matching the expected key.

#### Scenario: Prepare once, reuse within a scenario

- **WHEN** `given` creates a record for the current case and two clients submit the same intent
- **THEN** both see the same prepared record and key, a later case uses a different key, and setup calls are not fault targets

#### Scenario: Observe a group versus a sequence of attempts

- **WHEN** `read` is supplied for repeated or concurrent operations
- **THEN** it observes the group after its calls settle without serializing parallel calls; for resilience it instead observes each completed attempt before any next submission
- **AND** the caller's observation, not an automatically cloned application or a second call to `run`, determines the state available to verification

#### Scenario: Compare a full baseline, not just a fresh key

- **WHEN** a single-writer fixture snapshots both tables in `given` for a control and again for a later scenario, each starting after earlier work has settled
- **THEN** every observation in the later scenario uses its own unchanged baseline, including reads before and after retry; the control's unchanged rows are not new writes
- **AND** additions under unrelated keys, changes to prior rows and deletions remain visible to the invariant; a competing writer makes this method insufficient to attribute effects, not proof of success

#### Scenario: Keep failure evidence distinct

- **WHEN** an operation returns a declared HTTP error or a gRPC non-OK result, throws a programming or schema error, or is cancelled
- **THEN** a resolved protocol failure is not counted as success merely because the promise resolved, an invalid test is not a normal business refusal, and cancellation stops exploration rather than becoming a refusal

### Requirement: Await the verdict of an assertion

`verify` and `check.eventually` SHALL await each callback before deciding its outcome. Only `true` or normal assertion completion (`undefined`) succeeds. Literal `false` is a failed assertion, not a successful promise. Other return values SHALL be rejected as invalid callbacks, not coerced by truthiness. This rule does not turn a boolean returned by `read` into an assertion.

#### Scenario: An invariant returns false

- **WHEN** an idempotency or resilience `verify` returns `false` or resolves to `false` after asynchronous work
- **THEN** the case fails with a diagnostic naming `verify` and the false verdict, even with successful responses and no exception
- **AND** neither the action nor `verify` is retried to turn that failure into a pass

#### Scenario: A verifier throws or rejects

- **WHEN** `verify` throws or its promise rejects
- **THEN** the failure retains the original cause and the case context and does not enter the operation retry policy

#### Scenario: Assertion styles and invalid return values

- **WHEN** a callback returns `true`, completes without returning a value, or resolves to either
- **THEN** it succeeds; returning a string or resolving to an object instead is invalid, and `read: () => false` remains an ordinary comparable observation

#### Scenario: A forgotten return

- **WHEN** a block compares two values and returns nothing, as in `({ state }) => { state.orders === 1; }`
- **THEN** it passes like any completed assertion, because Tinfra does not inspect callbacks; the documentation states this limit and recommends the lint rule `no-unused-expressions` as an error

#### Scenario: An option that does not exist

- **WHEN** a scenario has an option that the check does not know, such as `fault` instead of `faults`
- **THEN** the check rejects with `scenario_failed` naming it, before `given` or `run`

### Requirement: Check the effect of submitting the same intent again

`check.idempotency` SHALL cover one submission, two consecutive submissions and two concurrent submissions on separate fresh cases. `verify` SHALL receive `mode`, the nonempty readonly `results` tuple in launch order, and `state` when `read` was provided. The single mode has one result and the sequential and concurrent modes have two. Protocol results SHALL retain their evidence and status-specific data. The check SHALL NOT infer a requirement for byte-identical responses from idempotency alone.

#### Scenario: A repeated purchase returns a different invoice ID

- **WHEN** both calls return 201 and a single row exists but the second response names a different invoice and the test compares the IDs
- **THEN** verification fails even though a row-count-only test would pass

#### Scenario: The later start finishes first

- **WHEN** the second concurrent operation completes before the first
- **THEN** `results[0]` still belongs to the first submission; a second item is available in both pair modes and not in single mode

#### Scenario: The contract allows different acknowledgements

- **WHEN** a successful create and replay return 201 and 200 with the same intended effect and the supplied assertions accept both
- **THEN** the check does not invent an equality failure or a hidden third submission

### Requirement: Bound an eventual assertion

`check.eventually(assertion, { timeoutMs, stableForMs?, signal? })` SHALL poll non-overlapping samples until success, deadline or cancellation. A synchronous or awaited `false` or a failed assertion SHALL reset the sampled stability interval, not the deadline. The check SHALL NOT repeat a separate mutation, assume continuous observation or accept late success.

#### Scenario: False is retryable only inside the explicit poll

- **WHEN** consecutive samples return `false`, resolve to `false`, then resolve to `true` before the deadline without a stability window
- **THEN** the check passes only on the third sample and never starts another while a previous sample is pending

#### Scenario: An asynchronous false breaks stability

- **WHEN** a successful sample is followed by a resolved `false` inside `stableForMs` and later successes cover less than a fresh full interval before timeout
- **THEN** the check fails rather than adding the two successful intervals together

#### Scenario: No sample succeeds

- **WHEN** every sample returns or resolves to `false` until the assertion deadline
- **THEN** the assertion rejects with the deadline and last false result; this is a failed assertion, not an exhausted exploration budget, and no late resolution can turn it green

#### Scenario: A duplicate appears shortly after success

- **WHEN** an assertion first sees one invoice, then two before the requested stability interval elapses, and never returns to one
- **THEN** the check does not pass on the first observation and reports the last assertion and elapsed bound

#### Scenario: The interval cannot fit

- **WHEN** the stability interval exceeds the deadline or a duration is invalid
- **THEN** the configuration is rejected before the first observation

#### Scenario: Cancel while waiting

- **WHEN** cancellation occurs between observations
- **THEN** no subsequent poll starts and the cancellation reason is preserved

### Requirement: Compose bounded explorations

Exploration SHALL share one `budget` (`maxScenarios`, `maxInjections`, `timeoutMs`) across all started cases: controls, learned orders, inputs, variations and fault cases. Each applied fault SHALL count against `maxInjections`, separately from its scenario. Calls and retries within one case are not fresh cases. Only resilience SHALL discover faults. Tinfra SHALL NOT implicitly multiply inputs, repeats and faults.

#### Scenario: Default exploration budget

- **WHEN** a check explores cases without a budget or a lower applicable limit
- **THEN** it has at most 500 scenarios, 5,000 injections and 120,000 ms for the whole exploration; those ceilings do not add cases to its plan

#### Scenario: Count reference work

- **WHEN** two orders are sampled twice each and twenty concurrent pairs are requested
- **THEN** the complete plan consumes twenty-four scenarios, not twenty-four calls; a cap of ten cannot be reported as completion of the requested plan

#### Scenario: Count injections apart from scenarios

- **WHEN** two scenarios with an `always()` fault match five calls
- **THEN** the report counts two scenarios and five injections; `maxInjections: 4` admits no fifth injection, stops the exploration and leaves the check `incomplete` unless a violation was found

#### Scenario: One budget for the whole campaign

- **WHEN** a new fault target is discovered after an input variation or the deadline expires during an attempt
- **THEN** no counter or clock restarts; expiry prevents new work, signals cancellable work, restores injected conditions and reports interrupted and unstarted work separately
- **AND** cleanup has its own bound; a time budget is not a promise to preempt arbitrary application code

#### Scenario: A generated case would target a borrowed system

- **WHEN** Tinfra itself would mutate a known borrowed target or generate a fault campaign against it without the authorization and bounds required by §11
- **THEN** it refuses before doing so; it neither claims to inspect arbitrary closures nor assumes GET authorizes side effects

### Requirement: Cap checks from the project or the target

A project and a binding MAY declare `limits` with `maxScenarios`, `maxInjections` and `timeoutMs`. Project limits SHALL apply to each check that gets the test's `signal` or faults of that project, and binding limits to each check whose faults name that binding, never to a whole run. The lowest applicable value SHALL win. Asking for more SHALL be refused before any work. A limit SHALL NOT grant permission or restrict calls the author writes.

#### Scenario: The lowest limit wins

- **WHEN** the project allows 50 scenarios and the `billing` binding allows 5 injections
- **THEN** a check with a fault on `billing` gets at most 50 scenarios and 5 injections, and a second check gets its own allowance

#### Scenario: A check without faults

- **WHEN** a project allows 50 scenarios and `check.idempotency` runs without `faults` and with the test's `signal`
- **THEN** the project limit applies; without that `signal`, or with one derived from it, only the limits of the check and the defaults apply

#### Scenario: A check asks for more

- **WHEN** a check requests 10 injections on a binding limited to 5
- **THEN** it is refused before preparation, controls or calls, naming the limit and where it is declared

#### Scenario: A check asks for no number

- **WHEN** a check relies on Tinfra's default plan and a limit is lower than that plan
- **THEN** the plan is made within the limit and the report shows the planned and completed counts; a limit below the smallest plan ends `incomplete`

#### Scenario: A limit is reached

- **WHEN** the allowance runs out before the plan completes and no violation was found
- **THEN** the check is `incomplete` and names the exhausted limit

#### Scenario: A limit without a grant

- **WHEN** a borrowed binding declares `limits` but no `allow` for the requested fault
- **THEN** the check is refused as if there were no limits

### Requirement: Report the evidence and its limits

Exploration SHALL report `passed` only for completed work with no violation, `failed` for a violation or `incomplete` for insufficient evidence. Both non-passing verdicts SHALL reject with `CheckError` carrying that `report`, replacing `Fragile`. Invalid setup, cancellation and cleanup failure SHALL retain distinct causes. A violation takes precedence over later budget exhaustion without hiding unfinished work.

#### Scenario: Inspect a non-passing check

- **WHEN** a caller catches the rejection of a failed or unfinished check
- **THEN** it is a `CheckError` whose `report` distinguishes `failed` from `incomplete`, without comparing message text; an ordinary test needs no `catch`

#### Scenario: Account for partial coverage

- **WHEN** four references and sixty-three of one hundred concurrent scenarios passed, the next was interrupted and thirty-six never started
- **THEN** the verdict is incomplete with sixty-seven passed, zero violations, one interrupted and thirty-six not started, not a success or a reported race

#### Scenario: Do not invent coverage

- **WHEN** discovery ends before the complete set of targets is known
- **THEN** the report distinguishes known outstanding, missed, bypassed and refused inputs from passes and does not invent a total or percentage

#### Scenario: Retain safe, useful evidence

- **WHEN** a verification fails or cleanup also fails
- **THEN** the diagnostic points to the test, includes the check, case, relevant outcome and bounded redacted difference, preserves cleanup evidence separately and does not persist live results, raw payloads, query strings, credentials or application snapshots by default

### Requirement: Classify the outcome of an operation

Every check SHALL read outcomes one way. A non-ok `Response`, returned, thrown or held as `response` by a result or an error, is a refusal below 500 and a crash from 500 up. `Classify a gRPC status` rules gRPC. A schema failure or any other thrown value is neither: it SHALL fail the check and be reported as itself. A transport error, told by the adapter's code, SHALL fail it unless a fault or a replay excuses it. Work ended by cancellation or a budget is none of these.

#### Scenario: A refusal written by the author

- **WHEN** `run` catches its own domain or SDK error, returns `new Response(null, { status: 409 })` and rethrows the rest
- **THEN** the operation is refused, whatever protocol its client uses

#### Scenario: A bug that throws only under concurrency

- **WHEN** an operation throws `Error('invariant broken')` only when two run at once
- **THEN** the check does not pass and reports that error

#### Scenario: An answer that cannot be decoded

- **WHEN** a gRPC call ends OK and its message cannot be decoded
- **THEN** it is neither a refusal nor a crash, and the check reports the decoding failure

#### Scenario: A result whose status is unknown

- **WHEN** `run` returns an object that is no `Response`, holds none and carries no outcome of an adapter
- **THEN** the check goes on and `verify` decides, and its messages say that it returned a value, not that it was accepted

#### Scenario: A foreign error object

- **WHEN** a thrown value has a `response` that is not a `Response`
- **THEN** its status is not guessed and it is reported as any other thrown value

### Requirement: Classify a gRPC status

`INVALID_ARGUMENT`, `NOT_FOUND`, `ALREADY_EXISTS`, `PERMISSION_DENIED`, `FAILED_PRECONDITION`, `ABORTED`, `OUT_OF_RANGE` and `UNAUTHENTICATED` SHALL be refusals. `Do not read an exceeded limit as a refusal` rules `RESOURCE_EXHAUSTED`. A call cancelled by its caller, the test or a budget is no outcome. `DEADLINE_EXCEEDED` after the call's own deadline is the transport code `timeout`. Every other non-OK status SHALL be a crash, whoever produced it. Status text SHALL NOT be read.

#### Scenario: A status that is a crash

- **WHEN** a call ends `UNKNOWN`, `UNIMPLEMENTED`, `INTERNAL`, `UNAVAILABLE`, `DATA_LOSS` or a `CANCELLED` that its caller did not cause, thrown by `call` or returned by `result`
- **THEN** the operation crashed and the report names the status

#### Scenario: The call's own deadline

- **WHEN** the `timeoutMs` of a call runs out, also when the server reports the same expiry first, within the precision of the timer
- **THEN** it is the transport code `timeout`

#### Scenario: A deadline that the server reports

- **WHEN** a server answers `DEADLINE_EXCEEDED`, its own or from a service it calls, while the call has time left or has no deadline
- **THEN** it is a crash, like an HTTP 504, and no replay clears it

#### Scenario: A gRPC connection that fails

- **WHEN** the port is closed, the name does not resolve or the connection drops
- **THEN** it is a crash named by its gRPC status, never `connection_refused`, `connection_lost` or `dns`, on Node and Bun
- **AND** with no fault that explains it the check fails, also after a replay

### Requirement: Do not read an exceeded limit as a refusal

`RESOURCE_EXHAUSTED` SHALL be a refusal only when the call received at least one trailer, because the client adds none to a status of its own. Without trailers nobody can tell whether the server did the work, so it is neither a refusal nor a crash: the check SHALL fail, naming the operation and the status, and no fault or replay SHALL clear it.

#### Scenario: A quota that the server refuses

- **WHEN** a server answers `RESOURCE_EXHAUSTED` before any headers, or with a trailer of its own
- **THEN** the operation is refused

#### Scenario: A reply over the client's limit

- **WHEN** a server does the work and ends OK, and its reply, unary or streamed, compressed or not, exceeds the client's limit
- **THEN** the check fails naming the operation and `RESOURCE_EXHAUSTED`, also after a replay, even if `verify` holds

#### Scenario: An exhaustion of unknown origin

- **WHEN** a server sends its headers and then `RESOURCE_EXHAUSTED` without a trailer
- **THEN** the check fails the same way, because the client sees the same as with a reply over its limit

### Requirement: Excuse a crash only when a fault explains it

In `check.idempotency` and `check.resilience` a fault SHALL excuse only HTTP 502, 503 or 504, gRPC `UNAVAILABLE` or `DEADLINE_EXCEEDED`, a timeout, or a connection that it cut itself. It MUST have failed a call of that submission, or its delay MUST still hold one when the submission ends. Any other crash SHALL fail the check whatever `verify` says. No more submissions are excused than faults applied. The report SHALL name each excused answer and its fault.

#### Scenario: A delay and an unrelated crash

- **WHEN** a call is delayed by 100 ms and gets its reply, the application answers 500 or 503 because of a bug, and `verify` holds
- **THEN** the check fails with that status

#### Scenario: A service slower than the application waits

- **WHEN** a delay still holds the call when the application gives up and answers 504, or when the test's own call times out
- **THEN** that answer is evidence and `verify` judges the result

#### Scenario: An injected reply loss

- **WHEN** the submission whose call lost its reply answers 502 and the replay succeeds
- **THEN** the 502 is evidence, the report names it with the fault, and `verify` judges the result

#### Scenario: A failed service answered with 500

- **WHEN** a call loses its reply and the application answers 500, because the error was not handled or because of another bug
- **THEN** the check fails, names the fault and says that 502, 503 or 504 report a failed service

#### Scenario: A fault that fails nothing

- **WHEN** the fault makes the service answer 200 and the application answers 503
- **THEN** the check fails

#### Scenario: A replay answers 500

- **WHEN** a replay answers 500 and the state is right, with or without a fault
- **THEN** the check fails and names the mode

#### Scenario: More crashes than faults

- **WHEN** one fault is applied and both concurrent submissions answer 502
- **THEN** the check fails

### Requirement: Attribute a fault before it excuses a concurrent submission

When two concurrent submissions run and passing needs a fault to excuse one, the check SHALL end `incomplete` unless the evidence proves which submission the fault reached. It is proven when no other submission was open as the broken call arrived, or when the fault cut the submission's own connection. The report SHALL name both answers, the fault and the missing proof. A failure that needs no attribution stays `failed`.

#### Scenario: A fault on one submission hides a bug in the other

- **WHEN** one of two identical purchases loses a reply and recovers, the other answers 503 because of a bug, and `verify` holds
- **THEN** the check is `incomplete`, because the same answers appear when the 503 comes from the lost reply

#### Scenario: Both submissions answer

- **WHEN** a fault acts on one of two concurrent submissions and neither crashes
- **THEN** no attribution is needed and `verify` judges the result

#### Scenario: A failure that needs no attribution

- **WHEN** one of the two answers 500, both answer 502 with one fault, or `verify` fails
- **THEN** the check is `failed`, not `incomplete`

#### Scenario: A call whose caller has already answered

- **WHEN** a submission answers before its call loses its reply, and the next submission is open by then and answers 502
- **THEN** the fault excuses neither, and the 502 fails the check

#### Scenario: Another connection lost at the same address

- **WHEN** a submission handles an injected reply loss, and then gets no response because the service drops another of its calls
- **THEN** the check does not pass: it is `incomplete`

#### Scenario: The same fault one submission at a time

- **WHEN** `check.resilience`, or the sequential mode, applies the fault to the only open submission, which answers 502
- **THEN** the fault is attributed and `verify` judges the result

### Requirement: Clear only some transport errors with a replay

An authorized replay MAY clear a refused connection, a `timeout` or a DNS failure. It SHALL NOT clear a crash that no fault explains, or a `connection_lost` that no fault cut itself.

#### Scenario: The application closes a connection

- **WHEN** the application closes the connection of a submission, also in reaction to a fault, and a `retryOnce` replay succeeds
- **THEN** the check fails with `connection_lost`

#### Scenario: The fault cuts the test's own connection

- **WHEN** `loseReply` acts on the service that `run` calls and a `retryOnce` replay succeeds
- **THEN** `verify` judges the result

### Requirement: Never pass without checking

A check SHALL end `passed` only after its smallest plan ran: for concurrency, both orders and one pair; for idempotency, its three modes; for resilience, the control and one applied fault; for a sweep, one step; for a case list, one case. Anything less SHALL be `incomplete` and name what did not run, also when a limit or an empty input planned it that way. A violation already found stays `failed`.

#### Scenario: A sweep with no steps

- **WHEN** the body of `check.sweep` returns without calling `step`
- **THEN** it rejects as `incomplete` and says that no step ran

#### Scenario: A limit smaller than the plan

- **WHEN** the limits allow one scenario for `check.idempotency`
- **THEN** it is `incomplete`, naming the limit and the modes that did not run

#### Scenario: No cases

- **WHEN** a check is given `cases: {}`
- **THEN** it is `incomplete` and says that there are no cases

### Requirement: Run every step of a sweep

`check.sweep(body)` SHALL pass `body` a `step(name, run)` function, run each step even if an earlier one failed, and need no final call. A step SHALL be judged as `verify` is. When `body` ends, it SHALL wait for steps still running and reject if any failed, naming each failed step and keeping its cause. An error thrown outside a step SHALL also reject, without hiding failed steps. It SHALL work with any runner.

#### Scenario: Two steps fail

- **WHEN** the first and third of three steps throw
- **THEN** all three run, and the sweep rejects naming both failed steps with their errors

#### Scenario: A step returns false

- **WHEN** a step returns or resolves to `false`
- **THEN** that step fails, and one that returns a number fails saying that it returned a number

#### Scenario: Nobody ends the sweep

- **WHEN** a step fails and the caller only awaits the sweep
- **THEN** the test fails; there is no final call to forget

#### Scenario: A step is not awaited

- **WHEN** `body` returns while a step is still running
- **THEN** the sweep waits for it and reports its failure

#### Scenario: The body throws between steps

- **WHEN** a step fails and `body` later throws outside any step
- **THEN** the sweep rejects with both failures

### Requirement: Keep local failures and transportable diagnostics apart

A failure SHALL keep its cause and assertion difference locally. The first failure SHALL stay primary, with release failures beside it. `TinfraError.diagnose(value)` SHALL return a versioned, bounded, data-only projection without running code of a foreign value. Tinfra errors SHALL NOT define `toJSON`, and a receiver SHALL NOT revive an error from that projection.

#### Scenario: Diagnose a value Tinfra did not create

- **WHEN** `diagnose` receives a foreign value with getters, `toJSON` or a proxy
- **THEN** it reports an unknown failure without invoking them, and the original value stays available locally

#### Scenario: A cause carries a secret

- **WHEN** a cause chain holds a bearer token, a database URI or an assertion body and the diagnostic leaves the process
- **THEN** none of them is in the projection, Tinfra logs or traces, in verbose mode too

#### Scenario: A worker cannot transport its exception

- **WHEN** a managed runner reports an assertion through IPC to a different copy of the SDK
- **THEN** the local runner retains the native failure and available diff; the receiver validates version, kind, stable code, safe context, cleanup and truncation metadata, without relying on exception identity
- **AND** incompatible or corrupt data cannot turn a failure into success or expose the original exception

#### Scenario: Release fails after the check

- **WHEN** an assertion fails and releasing a resource also fails
- **THEN** the assertion stays primary with its call site and the release failure is listed separately; if only release fails, it is primary

### Requirement: Authorize generated effects once

Calls a test author writes SHALL remain the author's decision. Effects Tinfra generates or injects on a borrowed target SHALL need an explicit grant on its declaration and bounded budgets, with no second flag or table; an unidentified target SHALL be refused. A grant SHALL NOT extend to another destination, operation or kind of effect.

#### Scenario: A fault is granted for one operation

- **WHEN** a borrowed declaration grants a fault on one operation and a check also asks for generated data or another operation
- **THEN** the grant covers only that fault; reject the out-of-scope plan before starting any work, including its control

#### Scenario: The destination changes

- **WHEN** an override or alias points a granted binding at another destination
- **THEN** the grant is not inherited

#### Scenario: The author writes a local address in the network

- **WHEN** a test declares `network({ services: { bank: 'http://localhost:4001' } })` and breaks its calls
- **THEN** no grant is asked for, because only loopback addresses are accepted there and the author chose both the address and the fault

#### Scenario: The contract does not know the operation

- **WHEN** a borrowed binding allows a fault on an operation that its HTTP client does not declare, or has no HTTP client
- **THEN** the fault is refused before any work, naming what is missing

### Requirement: Bound time and coverage without inventing evidence

Public durations SHALL be milliseconds on a monotonic clock. The nearest deadline SHALL win, and only remaining time SHALL cross processes. Startup, probe, test, call, campaign and cleanup budgets SHALL stay distinct; finalizers SHALL share the cleanup budget. Truncated or refused capture SHALL be recorded and SHALL NOT count as complete evidence.

#### Scenario: Several finalizers are slow

- **WHEN** releasing several resources exceeds the cleanup budget
- **THEN** no finalizer restarts it, and unconfirmed releases are reported

#### Scenario: Evidence is cut

- **WHEN** a capture limit truncates data that a verdict requires and no violation is established
- **THEN** the result is `incomplete`, reporting what was cut

### Requirement: Use observed operations without inventing causal evidence

Checks SHALL accept validated [web observations](../web-driver/spec.md) as operation evidence under the same status, crash and cancellation rules as other typed results. A single observed response is not proof of origin traffic, an intercepted hop, a successful write or absence of duplicates. Missing, ambiguous or incomplete evidence SHALL NOT be counted as a pass, business refusal or retryable transport error.

#### Scenario: Lose a backend reply while observing the browser

- **WHEN** an HTTP fault targets Billing's upstream 201 while the browser submits to Checkout
- **THEN** retain the scoped injection evidence separately from the page's 502, observe persistent effects before any retry and require a separately authorized same-intent action for recovery
- **AND** neither an observer timeout nor cancellation triggers a second click; the page cannot attest to an invisible server request

#### Scenario: Enforce a network invariant in a check

- **WHEN** an invariant requires the origin to have received a new purchase but a cache, revalidation, worker or unconfirmed source yields the expected page status
- **THEN** that status alone cannot discharge the invariant; missing proof produces incomplete coverage or a specific observation error, and an independently established violation still fails

#### Scenario: Compare two concurrent UI actions

- **WHEN** two clients act in different sessions or a grouped observation supplies several results
- **THEN** keep operation identity and explicit projections, require equivalent controls and prevent an unexpected 500 from matching an ordinary 409; a named result map is not one synthetic HTTP status
- **AND** `check.eventually` repeats a selected state assertion only, not the action or the observation's callback
