# web-model Specification

## Purpose

Describe the portable web model and reproducible, reviewed generated bindings. ADR 0014 is a draft; TINFRA-SPECIFICATION §§6.3–6.4 and 8.4 remain authoritative.

## Requirements

### Requirement: Represent web facts and their authority

The portable model SHALL describe framework-independent routes, pages and semantic locators with provenance. It SHALL distinguish declared definitions, static evidence and live observation; report conflicts and opaque facts; and SHALL NOT promote observations into authoritative definitions, expectations, assertions, expected values, or action outcomes.

#### Scenario: Conflicting route facts

- **WHEN** a declared route conflicts with an observed or discovered route
- **THEN** the result identifies both facts and their provenance and reports the conflict instead of silently choosing a replacement

#### Scenario: Dynamic content cannot be identified

- **WHEN** a stable semantic locator cannot be established
- **THEN** the result marks the fact opaque with a diagnostic rather than inventing a locator

#### Scenario: An observed locator is used by a generated client

- **WHEN** a generated client exposes a locator learned from live observation
- **THEN** the locator is persisted with observed provenance and is usable only to locate the element, without encoding an expected value, action outcome or other assertion, and without requiring per-element acceptance

### Requirement: Generate a reviewable typed web model

Generation SHALL deterministically produce typed artifacts from a portable model assembled from supported local project/configuration facts and, only when explicitly requested and authorized, live observed facts. It SHALL use stable semantic identifiers, report collisions, omit timestamps, absolute paths and secrets, and preserve existing ownership protections without overwriting handwritten, modified, unowned or arbitrary files.

#### Scenario: Unsupported discovery engine cannot complete a model

- **WHEN** the selected browser engine lacks a bounded-discovery implementation validated by shared conformance
- **THEN** Tinfra reports the engine and unsupported capability before claiming model completion, and does not replace missing evidence with guessed locators, an unbounded snapshot or results from another engine

#### Scenario: A model element is removed

- **WHEN** a reviewed model is regenerated after an element is removed
- **THEN** a consumer referencing that element fails type checking rather than resolving an unrelated element

#### Scenario: An output is edited by a developer

- **WHEN** a generated output no longer matches the ownership manifest
- **THEN** a write refuses to replace or delete it and identifies the conflict

#### Scenario: Automatic identifiers remain deterministic

- **WHEN** identical canonical inputs, tool versions and options are processed
- **THEN** artifact bytes and semantic identifiers are identical regardless of enumeration order, contain no timestamps, absolute machine paths or secrets, and report any identifier collision rather than silently renaming it

#### Scenario: Output root is selected safely

- **WHEN** `tinfra generate --output <path>` selects an artifact output root
- **THEN** Tinfra resolves it within the project root, rejects traversal or symlink escape, and uses that same effective root for web artifacts, ownership metadata and `generate --check`

#### Scenario: CLI output overrides the project default

- **WHEN** a project-configured output root and `tinfra generate --output <path>` are both supplied
- **THEN** the CLI path takes precedence for every generator type, while `--check` resolves the same effective root and generator inputs

#### Scenario: An output is not owned

- **WHEN** the selected output contains an unowned file, invalid manifest, or artifact changed since the ownership manifest was written
- **THEN** generation refuses to overwrite or delete it and reports the conflict

### Requirement: Check web model drift without mutation

`tinfra generate --check` SHALL compare local web inputs and owned artifacts at the effective output root without mutation, service/browser startup, page observation, discovery-generated network requests, or claims of live drift status. It SHALL report missing or stale local inputs and missing/unknown live evidence, never substitute stale live observations for current evidence. Configuration loading may create or remove transient files but remains trusted code.

#### Scenario: Model has changed

- **WHEN** an input change would alter the generated model
- **THEN** check mode reports drift and leaves all artifacts and application configuration unchanged

#### Scenario: Live evidence is absent

- **WHEN** checking a model whose selected inputs require live observation but no authorized observation is supplied
- **THEN** the check reports the missing input rather than starting an application, using stale live cache or claiming success

#### Scenario: Offline check does not claim live drift status

- **WHEN** check mode validates a model that can include observation-derived locators
- **THEN** it checks only locally available owned inputs and reports any missing live evidence, without launching a service or browser, making discovery-generated network requests, or claiming current live state was checked

### Requirement: Bind reviewed web models to typed client operations

The typed client SHALL derive page and element identifiers from generated models, expose typed operations without generated-file imports in tests, and NOT promote discovery into authoritative selectors, assertions or expectations. Clean projects SHALL generate without prior artifacts. `--check` SHALL remain offline and non-mutating. Live observation requires an explicit request and existing-policy consent; a generation flag alone is not consent.

#### Scenario: Tests validate existing generated artifacts first

- **WHEN** tests run without the approved generation-before-test option and a required web artifact is missing or stale
- **THEN** Tinfra reports it before resource acquisition without generating, observing pages or making discovery-generated network requests

#### Scenario: Tests reuse intact saved observation

- **WHEN** saved observed artifacts and their ownership and contract hashes are consistent and current verifiable static route evidence and candidates match
- **THEN** ordinary tests may use the saved evidence without regeneration or discovery network access, with an explicit warning that live state and application/service changes were not verified; `--check` still reports live evidence as unknown

#### Scenario: Saved observation cannot be verified locally

- **WHEN** an artifact is missing, edited or hash-inconsistent, verifiable static evidence differs, or static enumeration is incomplete
- **THEN** tests fail before resource acquisition and never treat the saved observation as current live state

#### Scenario: Generation-before-test requests live observation

- **WHEN** generation is requested as part of test execution and web generation requires live observation
- **THEN** Tinfra may request consent after presenting the exact configured command, fixed port, bounds and risks, but does not start an application or browser until consent is obtained; no separate live option is required

#### Scenario: A page or element is removed

- **WHEN** the model is regenerated after a declared page or element is removed
- **THEN** a test referring to its previous identifier fails type checking

#### Scenario: Bootstrap without generated files

- **WHEN** a clean consumer generates the web model for the first time using local inputs
- **THEN** configuration loading and generation succeed without importing an absent generated artifact or starting the application

#### Scenario: Unknown element

- **WHEN** a test passes an identifier not declared for the selected page
- **THEN** the test fails type checking instead of resolving an arbitrary selector

#### Scenario: Observed element is available without an acceptance gate

- **WHEN** an explicit, authorized live generation produces a semantic locator unique in the observed page state
- **THEN** a deterministic identifier is available through the typed client without per-element acceptance; the locator remains observed evidence, with no guarantee of future uniqueness or identity, and is not an assertion or authoritative declaration

### Requirement: Generate typed observed test identifier locators

The web model SHALL admit unique observed `data-testid` locators through the existing portable locator contract, with observed provenance and deterministic semantic element identifiers. The typed client SHALL expose them without generated-file imports in tests. Identical canonical inputs SHALL produce stable identifiers and bytes independent of enumeration order; collisions SHALL be diagnosed rather than silently renamed.

#### Scenario: Dynamic content is located but not asserted

- **WHEN** an observed element has a unique test identifier and its text changes between SSR responses or after hydration
- **THEN** the generated client can locate it by the identifier, while discovery does not turn its observed text into an expected value or assertion

#### Scenario: An observed identifier is not authoritative

- **WHEN** a test uses a locator learned from an observed test identifier
- **THEN** the identifier is evidence of a locator in that observed state, not a declaration, assertion, expected text, action outcome or guarantee of later uniqueness or identity

#### Scenario: Identifiers survive reordered observations

- **WHEN** the same canonical observed facts are enumerated in another order
- **THEN** generated model identifiers and bytes are unchanged and any identifier collision is reported

#### Scenario: A generated locator is removed or changed

- **WHEN** an authorized regeneration removes or changes an observed test identifier
- **THEN** the generated model reflects the new observation and a typed reference to a removed element fails type checking rather than resolving another element

### Requirement: Reuse complete saved observation artifacts in CI

Ordinary tests MAY reuse a complete saved generated web artifact set in another clean checkout or CI environment only after checking ownership, artifact and contract digests, matching current verifiable static route evidence and candidates, and complete static enumeration. Saved observation SHALL be identified as historical, not current live coverage. CI reuse SHALL NOT simulate consent or weaken live-observation authorization.

#### Scenario: Complete saved artifacts in a clean checkout

- **WHEN** a clean checkout receives the entire unchanged generated set and its manifest at the effective output root and all locally verifiable evidence matches with complete static enumeration
- **THEN** ordinary tests may use the saved locators without generation or discovery network access, with the historical-evidence warning

#### Scenario: Saved artifacts retain ownership protections

- **WHEN** a saved artifact set is reused
- **THEN** existing ownership and safe-output-root rules apply, every artifact digest and the saved contract digest are checked, and the warning states that running web state and application/service changes were not verified

#### Scenario: Artifact integrity or local evidence fails

- **WHEN** an artifact or manifest is missing, edited, hash-inconsistent, unsafe, or static candidates or route evidence differ, or static enumeration is incomplete
- **THEN** tests fail before resource acquisition and do not treat saved observation as current live state

#### Scenario: Live evidence is checked offline

- **WHEN** `tinfra generate --check` examines a reused observation
- **THEN** it reports live evidence as unknown without launching an application or browser, making discovery requests, or modifying artifacts

#### Scenario: Live regeneration in unattended CI

- **WHEN** CI requests live generation without an existing approved allow policy for that exact execution
- **THEN** it fails closed before application or browser startup rather than treating a generation flag, saved artifacts, or CI execution as consent

### Requirement: Register generated web models with the installed client entry

Generated web registrations SHALL augment the `tinfra` module, which also exports the typed web client, so a consumer needs no other package for the types. The ownership, saved-observation verification and live-consent guarantees of the requirements above SHALL apply to them.

#### Scenario: Consume a generated web registry outside the workspace

- **WHEN** an external fixture uses the generated model and registry with the installed package
- **THEN** its test receives the expected typed browser client without importing generated declarations in test code, and references to unknown pages or elements fail type checking
