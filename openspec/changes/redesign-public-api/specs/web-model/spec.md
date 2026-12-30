# Proposed 1.0 delta: optional models and control capabilities ([D18–D19](../../plan.md), draft ADR 0014, TINFRA-SPECIFICATION §§6.3, 8.3–8.4, 10.5, 11)

## REMOVED Requirements

### Requirement: Register generated web models with the installed client entry

**Reason:** Q01 withdraws `WebModels`. A model is local to its web binding, so nothing augments an entry for it.

**Migration:** Select the model through the web binding ("Associate a model through the web binding"). Page and control types come from that binding, with no registry augmentation.

#### Scenario: A model is used outside the workspace

- **WHEN** an external fixture uses a model selected by its binding with the installed package
- **THEN** unknown pages or elements still fail type checking, and no entry is augmented

## ADDED Requirements

### Requirement: Associate a model through the web binding

The model SHALL be optional. When selected, the binding SHALL resolve its model identity and project-relative artifact root from the project, without duplicating a driver, model key and filesystem root in the client call. Generation, runtime loading, setup and type registration SHALL agree on the same identity. A missing required model SHALL NOT silently degrade into a model-free test.

#### Scenario: First test without generating a model

- **WHEN** a caller supplies a browser driver to `web.bind` with no model or discovery source
- **THEN** opening the application root, manual semantic locators, the typed native page and supported passive observation work without scanning the app or requiring a generated registry

#### Scenario: Bind a declared or explicitly observed source

- **WHEN** a project declares a contract or explicitly selects observation and uses a custom output root
- **THEN** the chosen binding, driver and output root determine the generated model; tests import neither generated files nor a vendor-specific environment facade
- **AND** an incompatible or ambiguous model selection produces a diagnostic, not another project's model or silent driver substitution

#### Scenario: Clean checkout and drift

- **WHEN** configuration is loaded without its generated web artifacts or an existing artifact is stale
- **THEN** generation can plan independently of that output, but an ordinary modeled test fails before resource acquisition if required evidence is missing or stale
- **AND** offline checks do not start a browser or service, make discovery requests or claim live coverage; an intact saved observation remains historical under the existing digest, ownership and complete static-coverage checks

#### Scenario: Respect the consent boundary

- **WHEN** live discovery is requested without the required consent, even through generation before tests
- **THEN** Tinfra does not start the app, acquire or provision a browser, click, submit or infer a contract from an unverified response; passive observation of a user-authored action is not consent for discovery

### Requirement: Infer the destination and its controls

`open`, `goto` and `at` SHALL infer legal modeled page names, exact required path parameters and a destination-specific `ui` of named lazy controls. Page parameters SHALL be safely encoded for navigation and compared for recognition. Native operations and request evidence SHALL remain separate from control names. Dynamic or stale callers SHALL receive equivalent runtime checks.

#### Scenario: A parameterized route

- **WHEN** a model declares `order` with `/orders/:id` and `receipt`, and `checkout` with `pay`
- **THEN** `at('order', { id: '42' })` suggests `id` and returns a view with `ui.receipt`, not `ui.pay`; an unknown page, wrong or missing argument, or removed control fails type checking
- **AND** a different origin, different ID, unsupported route or unsafe path segment cannot be accepted by prefix matching or implicit navigation

#### Scenario: A model cannot shadow page operations

- **WHEN** a declared page has controls named `native`, `requests` or `observe`
- **THEN** they are addressed through `ui` only, and the page still supplies its SDK page, request evidence and observation method

#### Scenario: Stable names without healing

- **WHEN** previously reviewed identifiers conflict, disappear or become ambiguous after a render or regeneration
- **THEN** preserve deterministic semantic names and explicit declarations where supported, diagnose collisions, and fail missing or ambiguous uses rather than inventing a positional fallback or silently renaming an element
- **AND** unique observed test identifiers retain exact matching and provenance, not a guarantee of editability, future uniqueness or expected text

### Requirement: Distinguish finding a control from using it

A locator SHALL establish how to find a node, not what the node can do. Generated actions SHALL require a compatible explicit control declaration or sufficient structural evidence with provenance. Runtime actionability SHALL still be checked on the current resolved control. A label, ID, accessible name or spelling alone SHALL NOT confer `fill` or infer a business action.

#### Scenario: The Next.js label is not an input declaration

- **WHEN** `name` is only `{ by: 'label', label: 'Your name' }` and `greet` is a declared button
- **THEN** the unclassified control offers observation and waiting but not `fill`; the button offers `click` and not `fill`, and a literal test attempting either unsupported fill fails type checking
- **AND** declaring `control: 'textInput'` for `name` exposes `fill` without changing the label selector

#### Scenario: A supported input is temporarily disabled

- **WHEN** bounded discovery identifies a unique supported text input or textarea without interacting, but it is disabled until hydration
- **THEN** retain structural capability and observed provenance separately from live readiness; the action waits for a unique, enabled and editable target within the same deadline
- **AND** a replacement button, a read-only target that never becomes editable or multiple matching nodes cannot produce a successful fill

#### Scenario: Discovery cannot prove a capability

- **WHEN** an underlying engine only reports a role or test ID, or frame traversal, truncation or stale evidence prevents safe classification
- **THEN** emit only the supported facts and diagnostics; do not infer editing from a name, interact to test a hypothesis, or promote observed text to an assertion

#### Scenario: Migrate persisted model shapes together

- **WHEN** the generator starts preserving control classification and recognition criteria
- **THEN** update the versioned artifact contract, validators, saved-observation reader, emitted registry, runtime loader and ownership manifest together; stale formats require regeneration and unknown fields cannot silently create capabilities
- **AND** regenerating identical canonical inputs remains byte-stable, does not overwrite unowned edits, and a removed element is no longer available to a typed consumer
