# deterministic-scheduling Specification Delta

## Purpose

Describe the internal kernel that runs concurrent actors one declared operation at a time, in an order that can be chosen, recorded, repeated and explored. It has no public API: these requirements bind the internal module that later changes build on. Status: proposed, not implemented. See ADR 0029.

Terms: an **actor** is a named function taking part in a run. An **operation** is work an actor declares with `step`. A **decision** is the selection of one operation. A **run** is one execution of a scenario, and its **journal** is the ordered list of its decisions.

## ADDED Requirements

### Requirement: Control only declared operations

The kernel SHALL order only the operations that actors declare through the context it gives them. It MUST NOT replace or patch globals such as `Promise`, `fetch`, `Date` or `setTimeout`. It SHALL work from the base installation of `tinfra`, without containers, services, network access or downloaded components, and MUST NOT be exported from the package. Its documentation MUST state that code between operations, I/O started outside them and other processes are not controlled.

#### Scenario: Nothing global changes

- **WHEN** a run is in progress
- **THEN** `Promise`, `fetch`, `Date`, `setTimeout` and `setImmediate` are the same objects as before it started

#### Scenario: No new public name

- **WHEN** the API reports are checked after this change
- **THEN** no exported symbol or entry point was added, removed or altered

### Requirement: Identify operations by their meaning

An operation SHALL be identified by three separate fields: the actor name, the operation name and its occurrence, which counts from 1 the times that actor has requested that name in the run. Identity MUST NOT depend on arrival order across actors, and MUST NOT be compared as a joined string. Actors SHALL be ordered by comparing the code units of their names, not by insertion order or locale.

#### Scenario: Repeated name

- **WHEN** actor `a` requests `x` three times in sequence
- **THEN** the journal selects occurrences 1, 2 and 3 of `x` by `a`

#### Scenario: Names with separators

- **WHEN** actor `a:b` requests `c` and actor `a` requests `b:c`
- **THEN** they are two different operations

#### Scenario: Arrival order varies

- **WHEN** three actors reach their operations after a random number of microtasks or event-loop turns, over repeated runs with the same decisions
- **THEN** every run has the same journal

### Requirement: Run a step only when it is selected

`step(name, execute)` SHALL register the operation without calling `execute`. Once the operation is selected, the kernel SHALL call `execute` once with an `AbortSignal`, wait for it to settle, and then settle the promise `step` returned with the same value or error. Values SHALL be delivered by reference, without cloning. `checkpoint(name)` SHALL behave as a `step` that does no work.

#### Scenario: No effect before selection

- **WHEN** `alice` and `bob` both wait on an operation and `alice` is selected
- **THEN** `execute` of `bob` has not been called while that of `alice` runs

#### Scenario: Synchronous and asynchronous work

- **WHEN** one operation returns a value and another returns a promise
- **THEN** both `step` calls resolve with the value, and the journal does not distinguish them

#### Scenario: Operation error

- **WHEN** `execute` throws and the actor catches the error from `step`
- **THEN** the actor continues, its next operation can be selected, and the first decision has the outcome `failed`

#### Scenario: Live object

- **WHEN** an operation returns an object of the shared state and another actor changes it later
- **THEN** the first actor sees the change, because an operation that models a read must return a copy

### Requirement: Decide only when every actor is waiting

The kernel SHALL take a decision only when every unfinished actor is waiting on an operation. It MUST NOT infer this from elapsed time or a number of microtasks. Before each decision and before a run completes it SHALL let one event-loop turn pass, so that pending microtasks can reveal invalid use. That turn MUST NOT stand in for the condition. Code that an actor runs between requesting an operation and awaiting it is not controlled.

#### Scenario: Actors start one by one

- **WHEN** `a` runs three microtasks and `b` runs one before their first operation
- **THEN** the code of `a` before that operation finishes before `b` starts

#### Scenario: Undeclared wait inside an actor

- **WHEN** an actor awaits a timer between two operations while another waits on an operation
- **THEN** no decision is taken until the first actor requests its next operation or finishes

#### Scenario: Actor without operations

- **WHEN** an actor returns without requesting an operation
- **THEN** it counts as finished and the others continue

### Requirement: Follow expected decisions

A run SHALL accept a list of expected decisions, each with a selected operation and, optionally, the operations that must be enabled. It SHALL follow them in order and then select the first enabled operation in actor order.

#### Scenario: Explicit order

- **WHEN** the expected decisions are `bob` then `alice`, and both are waiting
- **THEN** `bob` is selected first

#### Scenario: Default order

- **WHEN** no decision is expected and `bob` and `alice` are waiting
- **THEN** `alice` is selected

### Requirement: Report divergence

A run SHALL end as `diverged`, with the expected decision and the operations enabled at that point, when the expected operation is not enabled, when the enabled operations differ from the expected ones, or when all actors finish with expected decisions left. It MUST NOT substitute another operation.

#### Scenario: Unknown operation

- **WHEN** the expected operation belongs to an actor that does not exist
- **THEN** the run ends as `diverged` without starting any operation

#### Scenario: Changed alternatives

- **WHEN** the expected operation is enabled but the list of enabled operations differs from the expected one
- **THEN** the run ends as `diverged` without starting it

#### Scenario: Expected decisions left over

- **WHEN** the actors finish after one decision and two were expected
- **THEN** the run ends as `diverged`

### Requirement: Record each decision before acting on it

The journal SHALL record, in order, the enabled operations, the selected operation and an outcome of `pending`, `completed` or `failed` for each decision. The entry SHALL exist before `execute` is called. The journal MUST be plain data and MUST NOT contain values, errors or any other application content. It SHALL live in memory only.

#### Scenario: Operation that never settles

- **WHEN** the selected operation never settles
- **THEN** the journal ends with that operation and the outcome `pending`

#### Scenario: Secret in a result

- **WHEN** an operation returns or throws a value containing a token
- **THEN** the serialized journal does not contain it

### Requirement: Report invalid use of a step

An actor SHALL have at most one operation requested at a time. The run SHALL end as `invalid_step`, naming the actor and the operation, when an actor requests an operation while another of its own is waiting or running, finishes while one is, or requests one after finishing. The run SHALL end this way even if the actor catches the error. A request that arrives after the run has ended cannot be reported.

#### Scenario: Parallel steps in one actor

- **WHEN** an actor awaits `Promise.all` of two steps, whether both are requested at once or the second some microtasks later
- **THEN** the run ends as `invalid_step`

#### Scenario: Nested step

- **WHEN** `execute` of an operation awaits another `step` of the same actor
- **THEN** the run ends as `invalid_step` instead of waiting forever

#### Scenario: Step nobody awaits

- **WHEN** an actor calls `step` and returns without awaiting it
- **THEN** the run ends as `invalid_step`

#### Scenario: Step after the actor finished

- **WHEN** a promise the actor left behind requests a step some microtasks after the actor returned
- **THEN** the run ends as `invalid_step`, also when it was the only actor

### Requirement: End each run with one outcome

A run SHALL return, not throw, exactly one typed status, the first that applies in time: `completed`, `setup_failed`, `actor_failed`, `check_failed`, `invalid_step`, `diverged`, `step_limit`, `stalled` or `cancelled`. The result SHALL include the journal and the names of the actors that started and did not finish.

#### Scenario: Completed run

- **WHEN** every actor finishes and an asynchronous `check` accepts the state
- **THEN** the run ends as `completed` with its journal and no unfinished actors

### Requirement: Report failures of the scenario

When `setup`, an actor or `check` throws, the run SHALL end as `setup_failed`, `actor_failed` or `check_failed` and include the original error. An actor that fails SHALL end the run without waiting for the others, also while it has an operation requested. `check` SHALL run only after every actor finished without error, and MAY be asynchronous.

#### Scenario: Actor fails before its first operation

- **WHEN** `a` throws before requesting an operation
- **THEN** the run ends as `actor_failed` with `a`, its error and an empty journal, and `check` is not called

#### Scenario: Broken property

- **WHEN** every actor finishes and `check` throws
- **THEN** the run ends as `check_failed` with that error and the complete journal

### Requirement: Bound the number of steps

A run SHALL require a maximum number of steps and a stall deadline, both positive integers, and reject other values before calling `setup`. It SHALL end as `step_limit` when an operation is waiting and the journal already has the maximum number of decisions.

#### Scenario: Endless actor

- **WHEN** an actor requests operations forever and the maximum is 5
- **THEN** the run ends as `step_limit` after 5 decisions

#### Scenario: Invalid limit

- **WHEN** the maximum number of steps is 0 or 1.5
- **THEN** the run is rejected and `setup` is not called

### Requirement: Report a stall, not a deadlock

A run SHALL end as `stalled`, naming the phase and the actor if there is one, when `setup`, an operation, the code of an actor between operations or `check` makes no progress within the deadline. It MUST NOT call this a deadlock. The documentation MUST say that synchronous code and endless chains of microtasks outside operations cannot be interrupted.

#### Scenario: Circular wait

- **WHEN** `a`, outside an operation, awaits a promise that only `b` can resolve, and `b` is waiting on an operation
- **THEN** the run ends as `stalled` naming `a`, without claiming a deadlock

#### Scenario: Lock held by a waiting actor

- **WHEN** `alice` holds a lock and waits on an operation, and the selected operation of `bob` waits for that lock
- **THEN** the run ends as `stalled` on the operation of `bob`

#### Scenario: Check that never settles

- **WHEN** `check` returns a promise that never settles
- **THEN** the run ends as `stalled` in the phase `check`

### Requirement: Keep the deadline real

The stall deadline SHALL use real time, SHALL never influence which operation is selected, and SHALL keep working when a test replaces the global timers after the module was loaded.

#### Scenario: Faked timers

- **WHEN** a test replaces `setTimeout` and `setImmediate` before a run whose operation never settles
- **THEN** the run still ends as `stalled`

### Requirement: Stop on cancellation

A run SHALL accept an `AbortSignal` and end as `cancelled` when it aborts. However a run ends, it SHALL start no further operation and abort the signal given to operations.

#### Scenario: Cancelled during an operation

- **WHEN** the signal aborts while an operation of `a` runs and `b` and `d` are waiting
- **THEN** the operation sees its signal abort, no other operation starts, the three actors are told, and the run ends as `cancelled`

### Requirement: Tell each actor once

When a run ends, it SHALL reject the operation each unfinished actor is waiting on or running, in actor order, so that the actor can clean up. An actor that was running its own code SHALL be told by the rejection of its next request. Any request after that SHALL never settle, so that an actor that retries on error cannot keep the process busy.

#### Scenario: Actor that swallows cancellation

- **WHEN** an actor catches every error and requests another operation in an endless loop, and the signal aborts
- **THEN** the run ends as `cancelled`, lists that actor as unfinished, and timers of the process keep firing

### Requirement: Leave nothing behind

Before returning, a run SHALL wait for its actors to finish or to request an operation again, for at most one stall deadline in total. It SHALL leave no listener on the caller's signal and cause no unhandled rejection of its own.

#### Scenario: Actor that does not finish

- **WHEN** an actor awaits something that never settles after it was told to stop
- **THEN** the run returns after at most one stall deadline and lists that actor as unfinished

#### Scenario: No leaks

- **WHEN** a whole exploration ends with a caller's signal that never aborts
- **THEN** that signal has as many listeners as before and no unhandled rejection was reported

### Requirement: Keep runs independent

Runs SHALL share no state through the module. Any number of runs and explorations SHALL be able to proceed at once in one process with the same results as alone.

#### Scenario: Simultaneous explorations

- **WHEN** 20 explorations of the same scenario run at once
- **THEN** each reports the same number of runs and the same journal as one that runs alone

### Requirement: Explore every order within a limit

An exploration SHALL run a scenario repeatedly, calling `setup` and creating the actors anew for each run, and visit the orders of its operations depth first, each at most once. It SHALL require a maximum number of runs, a positive integer. Between runs it SHALL retain no more than the journal of the last one.

#### Scenario: All orders

- **WHEN** three actors request two operations each
- **THEN** the exploration ends as `exhausted` after 90 runs

### Requirement: Say what an exploration covered

An exploration SHALL stop at the first run that does not complete and return it with the number of runs made. Otherwise it SHALL report `exhausted` only when no order remains, and `run_limit` when some do. `exhausted` MUST be described as covering the orders of the declared operations of that scenario, not every behavior of the application.

#### Scenario: First failure

- **WHEN** the second run of an exploration fails its check
- **THEN** no third run starts, and the result contains that run and the count 2

#### Scenario: Limit reached

- **WHEN** two actors request two operations each and the maximum is 3 runs
- **THEN** the exploration ends as `run_limit` after 3 runs, not as `exhausted`

### Requirement: Detect scenarios that change by themselves

An exploration SHALL check each repeated prefix against the enabled operations recorded before, so that a scenario that behaves differently under the same decisions ends as `diverged` instead of giving a misleading result.

#### Scenario: Scenario with hidden randomness

- **WHEN** an actor requests a different operation in the second run under the same decisions
- **THEN** the exploration fails with a run that ended as `diverged`

### Requirement: Find and repeat known concurrency bugs

The kernel SHALL find the following failures by exploration, repeat them from the decisions of their journal, and give the same results on the Node.js and Bun versions the repository supports.

#### Scenario: Expired after renewal

- **WHEN** `expiry` reads a copy of an expired subscription and then writes `expired`, while `renewal` extends it, sets it active and increments its version in one operation
- **THEN** the exploration ends with `check_failed` and the order `expiry` read, `renewal` write, `expiry` write
- **AND** when `expiry` writes only if the version is still the one it read, the exploration ends as `exhausted` after 3 runs

#### Scenario: Two withdrawals

- **WHEN** `alice` and `bob` each read a balance of 100 and withdraw 80 if it is enough, and the check allows one withdrawal
- **THEN** the exploration ends with `check_failed` in an order where both read before either withdraws

#### Scenario: Repeated failure

- **WHEN** the decisions of a failed run are given to 1000 new runs whose actors arrive with random delays
- **THEN** every run ends with the same status and the same journal

#### Scenario: Same result on both runtimes

- **WHEN** the same scenarios run on Node.js and on Bun
- **THEN** their statuses, run counts and journals are identical
