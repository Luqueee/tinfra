# Specification Delta

## Purpose

Define the proposed shared testing vocabulary, repeated-operation and eventual assertions, and evidence bounds of `tinfra/checks` (D07–D08). This is a behavioral capability, not a new npm package or internal module. The network-survival and concurrent-operations deltas own fault exploration and pair comparison. See [the plan](../../plan.md) for P07–P09, which remain unratified. TINFRA-SPECIFICATION §§1.3, 7–8, 11 and ADR 0029 limit the claims and scope of these checks.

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

Each scenario SHALL start with a fresh `id`, `input` and cancellation signal. Optional `given` runs before injection; its awaited result becomes `data` for execution and observation. Repetitions and retries SHALL reuse that identity and data, never another scenario's observations. Callers must isolate or filter the application data they read.

#### Scenario: Prepare once, reuse within a scenario

- **WHEN** `given` creates a record for the current case and two clients submit the same intent
- **THEN** both see the same prepared record and key, a later case uses a different key, and setup calls are not fault targets

#### Scenario: Observe a group versus a sequence of attempts

- **WHEN** `read` is supplied for repeated or concurrent operations
- **THEN** it observes the group after its calls settle without serializing parallel calls; for resilience it instead observes each completed attempt before any next submission
- **AND** the caller's observation, not an automatically cloned application or a second call to `run`, determines the state available to verification

#### Scenario: Keep failure evidence distinct

- **WHEN** an operation returns a declared HTTP error or a gRPC non-OK result, throws a programming or schema error, or is cancelled
- **THEN** a resolved protocol failure is not counted as success merely because the promise resolved, an invalid test is not a normal business refusal, and cancellation stops exploration rather than becoming a refusal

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

`check.eventually(assertion, { timeoutMs, stableForMs?, signal? })` SHALL re-evaluate the supplied observation and assertion until it succeeds or the deadline or cancellation intervenes. An optional stability interval SHALL require success at every sampled observation throughout that interval; a failed sample restarts the interval, not the overall deadline. It SHALL NOT imply continuous observation or re-execute a separate mutation.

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

Exploration SHALL share one `budget` (`maxScenarios`, `timeoutMs`) across all started cases, including controls, learned orders, named inputs, variations and injections. Calls and retries within one case are not fresh cases. A concrete fault MAY modify one check; only resilience SHALL automatically discover faults. Tinfra SHALL NOT implicitly multiply inputs, repeats and faults.

#### Scenario: Count reference work

- **WHEN** two orders are sampled twice each and twenty concurrent pairs are requested
- **THEN** the complete plan consumes twenty-four scenarios, not twenty-four calls; a cap of ten cannot be reported as completion of the requested plan

#### Scenario: One budget for the whole campaign

- **WHEN** a new fault target is discovered after an input variation or the deadline expires during an attempt
- **THEN** no counter or clock restarts; expiry prevents new work, signals cancellable work, restores injected conditions and reports interrupted and unstarted work separately
- **AND** cleanup has its own bound; a time budget is not a promise to preempt arbitrary application code

#### Scenario: A generated case would target a borrowed system

- **WHEN** Tinfra itself would mutate a known borrowed target or generate a fault campaign against it without the authorization and bounds required by §11
- **THEN** it refuses before doing so; it neither claims to inspect arbitrary closures nor assumes GET authorizes side effects

### Requirement: Report the evidence and its limits

Exploration SHALL report `passed` only for completed work with no violation, `failed` for a violation or `incomplete` for insufficient evidence. Both non-passing verdicts SHALL reject with a structured report. Invalid setup, cancellation and cleanup failure SHALL retain distinct causes. A violation takes precedence over later budget exhaustion without hiding unfinished work.

#### Scenario: Account for partial coverage

- **WHEN** four references and sixty-three of one hundred concurrent scenarios passed, the next was interrupted and thirty-six never started
- **THEN** the verdict is incomplete with sixty-seven passed, zero violations, one interrupted and thirty-six not started, not a success or a reported race

#### Scenario: Do not invent coverage

- **WHEN** discovery ends before the complete set of targets is known
- **THEN** the report distinguishes known outstanding, missed, bypassed and refused inputs from passes and does not invent a total or percentage

#### Scenario: Retain safe, useful evidence

- **WHEN** a verification fails or cleanup also fails
- **THEN** the diagnostic points to the test, includes the check, case, relevant outcome and bounded redacted difference, preserves cleanup evidence separately and does not persist live results, raw payloads, query strings, credentials or application snapshots by default
