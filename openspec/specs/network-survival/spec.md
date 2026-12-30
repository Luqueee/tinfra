# network-survival Specification

## Purpose

Describe how a test checks that an application keeps its promises when the network between services misbehaves, when two clients act at once and when the data changes slightly. Status: implemented, as a preview whose API may change in a minor version.

## Requirements

### Requirement: Stand between an application and its HTTP services

`tinfra` SHALL export `network(options?)`, which resolves to a `Network` once every service in `options.services` has its own local HTTP address in `url`, keyed by name. A service SHALL be the address of a running one or a function from `Request` to `Response` that plays its part. The network SHALL work without a `tinfra.config.ts`, managed infrastructure or a particular test runner.

#### Scenario: A running service

- **WHEN** a test calls `network({ services: { bank: 'http://127.0.0.1:4001' } })` and the application sends `POST /charges?x=1` to `net.url.bank`
- **THEN** the service at port 4001 receives that method, path, query and body, and the application receives its response

#### Scenario: An application that already has its address

- **WHEN** `ports` is `{ bank: 4101 }` and `host` is `'0.0.0.0'`
- **THEN** `bank` listens on port 4101 of every interface; without them it listens on a free port of `127.0.0.1`

### Requirement: Forward calls unchanged

Outside a broken call, the network SHALL pass on the method, path, query, end-to-end headers and body of each call, and SHALL return the status, end-to-end headers and body of the service.

#### Scenario: A service played by a function

- **WHEN** `services.bank` is `() => Response.json({ paid: true })`
- **THEN** a call to `net.url.bank` receives that response and no other process is needed
- **AND** the `url` of the `Request` starts with `net.url.bank`, so that the function can build links to itself

#### Scenario: The real service is down

- **WHEN** the application calls `net.url.bank` and nothing answers at the address of `bank`
- **THEN** the connection of the application is closed without a response, and the network stays usable

### Requirement: Refuse a network that would mislead or reach too far

`network` SHALL reject with a `TinfraError` coded `invalid_network` that names the service, and SHALL leave no address open, when an address is not an `http:` or `https:` URL, carries credentials, or its host is not `localhost`, `127.0.0.1` or `[::1]`; when `ports` names an unknown service; or when a port cannot be opened. The message SHALL NOT contain the credentials. A service elsewhere remains reachable through a function the user writes.

#### Scenario: A remote address

- **WHEN** `services.bank` is `'https://api.bank.example'`
- **THEN** `network` rejects with `invalid_network` naming `bank`, before any call is made

#### Scenario: A port already in use

- **WHEN** two services are declared and the port of the second is taken
- **THEN** `network` rejects with `invalid_network` and the address of the first is closed

### Requirement: Close the network

`Network` SHALL be `AsyncDisposable` and have `close()`. Closing SHALL cancel a running `survives`, end open connections and free every port. Closing again SHALL do nothing.

#### Scenario: The test ends

- **WHEN** a test that declared `await using net = await network(...)` ends, passing or failing
- **THEN** every port it opened is free again

#### Scenario: Close while a scenario runs

- **WHEN** `close()` is called while `survives` runs
- **THEN** `survives` rejects, no later attempt starts and the ports are free

### Requirement: Describe a scenario with what happens and what must be true

`net.survives(scenario)` SHALL take `run(id, data)`, what the client does, and `check(id, data)`, what must be true in the end. `id` SHALL be new for each attempt and the same when the client of that attempt tries again. `data` SHALL come from `example` or from each entry of `variants`, replaced by the result of `given(id, data)` when `given` is present. Nothing SHALL be broken while `given` runs.

#### Scenario: Something must exist before

- **WHEN** `given` creates a cart and returns it
- **THEN** `run` and `check` receive that cart as `data`, and calls made by `given` are neither broken nor listed

### Requirement: Check the scenario before breaking anything

`run` SHALL count as failed for the client when it throws, or when it returns a `Response` that is not `ok` or a value whose `response` is one, as Tinfra's typed clients do; `check` SHALL count as failed when it throws or returns `false`. Each example and variant SHALL first run once unbroken. If it fails, `survives` SHALL reject with a `TinfraError` coded `scenario_failed` saying that it fails on its own, with the original error as `cause` when there is one.

#### Scenario: The scenario does not work yet

- **WHEN** `check` fails in the unbroken attempt
- **THEN** `survives` rejects with `scenario_failed` naming the variant, and no call was broken

#### Scenario: A typed client that does not throw

- **WHEN** `run` returns `client.result(…)` or `client.raw(…)` and the application answered 422
- **THEN** `survives` rejects with `scenario_failed` and says that the client saw 422

### Requirement: Fail when the application does not use the network

When `services` has at least one entry and no unbroken attempt made a call through the network, `survives` SHALL reject with `scenario_failed` and say that the application does not use the addresses in `url`. Without services, `survives` SHALL try only what needs no call to break.

#### Scenario: The application keeps the real address

- **WHEN** the application calls the bank directly and not `net.url.bank`
- **THEN** `survives` rejects and names the addresses to use, instead of passing without having broken anything

#### Scenario: An application that calls no other service

- **WHEN** a test calls `network()` and then `survives`
- **THEN** it tries two clients at once and the small changes, and the absence of calls is not an error

### Requirement: Try two clients at once

For each example and variant, `survives` SHALL run two clients at the same time with the same `id` and data, and SHALL hold matching calls to a service for a bounded time so that they meet. If both clients fail, one SHALL try again after the application is quiet. `check` SHALL then hold and, unless `allowCrashes` is `true`, no client SHALL have crashed. A crash SHALL NOT by itself break an attempt with a broken call.

#### Scenario: A repeated purchase

- **WHEN** both clients buy with the same `id`, the application charges twice and `check` expects one charge
- **THEN** the attempt is reported as broken under `twice at once`

#### Scenario: One of two clients crashes

- **WHEN** the application answers 500 to the second client and `check` holds
- **THEN** the attempt is reported as broken under `twice at once`, and the same application that answers 409 passes

#### Scenario: What a crash is

- **WHEN** `run` returns a status of 500 or more, throws an error whose `response` is a `Response` with such a status, or throws a `TypeError` with no `response` or an `ok` one, also when the client tries again
- **THEN** that client crashed, and any other thrown error is a refusal

#### Scenario: A crash and a failed check

- **WHEN** a client crashes and `check` fails
- **THEN** the report says what `check` said; when only the crash is wrong, it says not to crash and names `allowCrashes`

#### Scenario: A crash that is expected

- **WHEN** the same application runs with `allowCrashes: true`
- **THEN** `twice at once` passes because `check` holds

#### Scenario: A service is unreachable

- **WHEN** the application answers 503 because the call to its service was broken, and the retry of the client leaves the state that `check` expects
- **THEN** the attempt passes

### Requirement: Break one call at a time

For each distinct call seen in the unbroken attempts, `survives` SHALL run one attempt per fault in which only that call fails: `unreachable`, the service never receives it and the caller gets no response; `reply lost`, the service completes it and the caller gets no response; and `error 503`, the service never receives it and the caller gets status 503. `reply lost` SHALL NOT be tried for `GET`, `HEAD` and `OPTIONS`.

#### Scenario: The reply of a charge is lost

- **WHEN** the bank charges, the reply is lost, the client sees an error, tries again and the bank charges a second time
- **THEN** the attempt is broken, and the report says that the bank did the call but its reply was lost, what the client saw and what `check` said

### Requirement: Retry as the same client

When the client fails in an attempt with a broken call, it SHALL try again once with the same `id` after the application is quiet.

#### Scenario: The application recovers

- **WHEN** a call fails and the application or the retry of the client leaves the state that `check` expects
- **THEN** the attempt passes, even if the client saw an error first

### Requirement: Know which call is which

Calls SHALL be the same when service, method, path with its identifiers generalized, and position among equal calls match. A call that another variant already tried SHALL be reported as not tried, naming that variant. A call that arrives late from an earlier attempt and carries its `id` SHALL be neither broken nor counted.

#### Scenario: Two variants make the same call

- **WHEN** the variants `card` and `voucher` both make `POST /charges`
- **THEN** it is broken with the first one, and reported for the second as not tried

#### Scenario: The call does not happen again

- **WHEN** the call to break is not made in two attempts
- **THEN** it is reported as not tried, never as passed

### Requirement: Give the application time to recover

After each attempt `survives` SHALL wait until the application makes no calls through the network for a period learned from the unbroken attempts and no longer than `patience`, bounded even for an application that never stops calling. It SHALL then repeat `check` until it passes or `patience` milliseconds go by, 5000 by default. After a lost reply it SHALL also wait up to `patience` for a repetition by the application before the first `check`.

#### Scenario: A background worker finishes later

- **WHEN** `check` fails at first and passes 2 seconds later
- **THEN** the attempt passes

#### Scenario: A worker repeats a call whose reply was lost

- **WHEN** a background worker repeats the call within `patience` and that duplicates the effect
- **THEN** `check` runs after the repetition and the attempt is broken

### Requirement: Try small changes to the example

When `example` is present, `survives` SHALL also try up to `changes` variations of it, 100 by default and none with `0`, after every other attempt. Each variation SHALL change one value of plain JSON data and keep its type: numbers, texts, booleans and lists; other values SHALL stay as they are. Fields SHALL take turns, edge values first and random ones later. The same example and `seed` SHALL give the same candidates in the same order.

#### Scenario: A total nobody thought of

- **WHEN** `example` is `{ total: 4200 }` and the application accepts `{ total: 0 }` without charging
- **THEN** the report shows `total: 0` instead of `4200` as broken, without the user having written that case

#### Scenario: Repeat the same changes

- **WHEN** a failing report shows a seed and the test runs again with it against the same application and example
- **THEN** the same candidates are tried in the same order

#### Scenario: Only named data

- **WHEN** a scenario has `variants` and no `example`
- **THEN** no variation is invented

### Requirement: Follow what a small change reveals

After the first broken change of a field, `survives` SHALL leave out the rest of that field. A call first seen in an accepted change SHALL also be broken once per applicable fault, with the data of that change.

#### Scenario: A field that is already broken

- **WHEN** `total: 0` is broken and other fields remain
- **THEN** no other value of `total` is tried, and the remaining changes go to the other fields

#### Scenario: A change that takes another path

- **WHEN** an accepted change makes the application call `POST /refunds` for the first time
- **THEN** that call is also broken, once per fault

### Requirement: Tell refused data from broken behavior

An unbroken small change SHALL be broken when its client crashed, as in `twice at once`, or when it is accepted and `check` fails. It SHALL be refused, and not a failure, when `given` rejects it or when its client saw any other error. `allowCrashes` SHALL NOT change this. When changes were refused, `survives` SHALL run the example once more and say in the report if the application now refuses it too.

#### Scenario: Validation works

- **WHEN** the application answers 422 to `total: -1`
- **THEN** the change counts as refused and the scenario can still pass

#### Scenario: The application crashes

- **WHEN** the application answers 500 to an empty text
- **THEN** the change is broken even if `check` would pass

#### Scenario: The attempts used something up

- **WHEN** the application refuses the original example after the changes, for example because stock ran out
- **THEN** the report says so and suggests creating it in `given`

#### Scenario: A small change crashes and crashes are allowed

- **WHEN** the scenario has `allowCrashes: true` and `run` throws `HttpStatusError` with status 500 for `total: 0`
- **THEN** the change is broken

### Requirement: Report what broke in the words of the test

The text of a report SHALL include how many attempts broke, a table by call and fault, the count of passed, broken and refused changes, the seed, and for each distinct consequence its cause, what the client saw and the message of `check`. Attempts not tried SHALL be distinguishable from those that passed.

#### Scenario: Two causes with the same consequence

- **WHEN** two attempts leave the client and `check` with the same result
- **THEN** both causes are listed above one explanation

### Requirement: Fail the test when something broke

`survives` SHALL resolve to a `SurvivalReport` when nothing broke. Otherwise it SHALL reject, after trying everything, with `Fragile`, a `TinfraError` coded `fragile` that carries the same `report` and whose message is its text. The trace of any `TinfraError` it rejects with, except `signal.reason`, SHALL start where `survives` was called.

#### Scenario: Any test runner

- **WHEN** `survives` rejects inside a test of Vitest, `node:test` or `bun:test`
- **THEN** that test fails and its output contains the report and the line of the test

### Requirement: Keep payloads out of the report

The report and errors SHALL NOT contain headers, query strings, or request or response bodies seen by the network or returned by `run`. They MAY contain the path of a call, the status, the values of the example that the user wrote and the messages of errors thrown by the user's own functions.

#### Scenario: A call with a token

- **WHEN** a broken call carries an `Authorization` header and a query string
- **THEN** the report shows its method, generalized path and service, and neither of those

### Requirement: Run one cancellable scenario at a time

A `Network` SHALL run one `survives` at a time: a second one started before the first settles SHALL reject with a `TinfraError` coded `network_busy` without running anything. `survives` SHALL accept `signal`; when it aborts, no later attempt SHALL start and `survives` SHALL reject. The network SHALL remain usable after a `survives` settles.

#### Scenario: Two scenarios at once

- **WHEN** a test starts two `survives` on one network without waiting for the first
- **THEN** the second rejects with `network_busy` and the first is not affected

#### Scenario: The runner cancels the test

- **WHEN** the signal of the test aborts during an attempt
- **THEN** `survives` rejects without starting another attempt, and calls held by the network are released
