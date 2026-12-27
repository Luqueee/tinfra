## MODIFIED Requirements

### Requirement: Select the resources a test run acquires

`tinfra test` SHALL host only inferred or explicitly requested bindings and their dependencies by default. `testing({ inferNeeds: false })` SHALL disable analysis and host all resources. `--only=<binding>[,<binding>...]` (`testProjects` option `only`) SHALL override either selection. Unknown names SHALL fail before acquisition. Requests for unhosted resources SHALL fail with `missing_resource` naming the resource.

#### Scenario: Host a subset

- **WHEN** the caller runs `tinfra test --only=api` and `api` depends on `db` while `cache` is unrelated
- **THEN** `api` and `db` are acquired, `cache` is not started, and all are released when the run ends

#### Scenario: A test needs a resource that was not selected

- **WHEN** a test needs `cache` and the run was started with `--only=api`
- **THEN** the test fails with a `missing_resource` error naming `cache`

#### Scenario: Reject an unknown name

- **WHEN** the caller runs `tinfra test --only=missing`
- **THEN** it fails with an `unknown_binding` error before acquiring any resource

#### Scenario: Default selection

- **WHEN** a managed run has no explicit selection or project setting and only its selected test files request `api`
- **THEN** the host starts `api` and its dependencies, not unrelated resources

#### Scenario: Disable inference

- **WHEN** the caller runs `tinfra test` without `--only` and the project sets `testing({ inferNeeds: false })`
- **THEN** every declared resource is acquired

#### Scenario: Infer the resources of selected files

- **WHEN** the project uses the default settings and a selected Tinfra test destructures `{ api, sql: db }` in its callback without an explicit `needs` array
- **THEN** the callback receives `api` and `sql`, and the CLI hosts their dependencies but does not host unrelated resources

#### Scenario: Same-file registrations

- **WHEN** a selected file declares a managed test directly using its imported runner adapter
- **THEN** the CLI analyzes its inline callback or literal selection without executing the file; importing a prebuilt test function is not a request to host all resources

#### Scenario: Reject dynamic argument keys

- **WHEN** an inferred callback uses a rest or computed property in its binding pattern
- **THEN** the CLI reports the unsupported declaration rather than guessing which resources to host
