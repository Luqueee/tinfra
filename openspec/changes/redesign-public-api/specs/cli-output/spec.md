# Proposed 1.0 delta: exit codes of test runs ([Q04](../../plan.md), Tinfra specification §4.6)

## ADDED Requirements

### Requirement: Exit with one predictable code

`tinfra test` SHALL exit with 0 only for a confirmed pass, 1 for a failed test or an `incomplete` check, 2 for a configuration, usage or compile error, 3 for an infrastructure or internal failure and 130 when the user cancels. With several failures, the first that applies of 130, 3, 2 and 1 SHALL win. The report SHALL still show the test failure first.

#### Scenario: A test and a release fail

- **WHEN** an assertion fails and a database cannot be released afterwards
- **THEN** the report shows the assertion first and the release failure after it, and the command exits with 3

#### Scenario: A check could not finish

- **WHEN** the only problem is a check that ends `incomplete`
- **THEN** the command exits with 1 and the report says `incomplete`, not that a violation was found

#### Scenario: The runner never confirms its result

- **WHEN** a worker exits with 0 without confirming its results and closure
- **THEN** the command exits with 3
