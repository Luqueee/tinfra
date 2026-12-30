## Purpose

Describe supported OpenAPI import, portable HTTP contracts and generated artifacts. Evidence: `packages/tinfra/test/sources/compiler/` and `packages/tinfra/test/artifacts/codegen/`.

## Requirements

### Requirement: Import the supported OpenAPI subset

The compiler SHALL import the documented OpenAPI 3.1 subset into portable HTTP contracts and reject unsupported features rather than silently ignoring them.

#### Scenario: Import supported operations

- **WHEN** a document contains supported GET, POST, PUT, PATCH or DELETE operations with named scalar path, query or header parameters, supported query arrays, JSON bodies and explicit numeric responses
- **THEN** the importer produces portable operations retaining parameter locations, requiredness and schema references

#### Scenario: Reject unsupported serialization

- **WHEN** a document uses cookie parameters, unsupported serialization styles, non-JSON bodies, security declarations or remote references
- **THEN** import fails rather than silently omitting those features

#### Scenario: Ignore descriptive parts on request

- **WHEN** the caller passes `ignore` with any of `extensions`, `security` or `headers`
- **THEN** only those parts (`x-*` fields; `security` and `components.securitySchemes`; response `headers` and `components.headers`) are dropped before import, property names, examples and enum values that look like extensions are kept, and every other unsupported feature still fails

#### Scenario: Keep keywords next to a `$ref`

- **WHEN** a schema has `$ref` together with other keywords
- **THEN** the importer keeps both as an `allOf` of the reference and the sibling keywords

#### Scenario: Raise the slice limits explicitly

- **WHEN** a document exceeds 20 operations or 128 schemas
- **THEN** import fails unless the caller passes larger `limits`, and the message has the operation and schema counts of the document, the limits and the `limits` value that raises each exceeded one

#### Scenario: Import `format` as an annotation

- **WHEN** a schema uses `format`
- **THEN** it is kept in the contract and clients do not assert it

### Requirement: Import JSON suffix response media types

The OpenAPI importer SHALL accept a response whose only media type is `application/json` or an `application/*+json` type, such as `application/problem+json`, and import its schema as a JSON response. It SHALL keep rejecting other media types and responses that declare more than one. Request bodies SHALL remain `application/json` only, because the client sends that type.

#### Scenario: Problem Details response

- **WHEN** an operation declares a `409` response with only `application/problem+json`
- **THEN** generation succeeds and the client validates and decodes that body as JSON

#### Scenario: Non-JSON response

- **WHEN** a response declares `text/plain` or `application/xml`
- **THEN** generation fails naming the unsupported field

#### Scenario: Several media types

- **WHEN** a response declares both `application/json` and `application/problem+json`
- **THEN** generation fails, because one schema cannot be chosen

### Requirement: Generate HTTP clients

The generator SHALL produce HTTP clients from a portable contract without starting services or reading framework source. Generated clients SHALL use `tinfra` and `ajv@8.17.1` as runtime dependencies.

#### Scenario: Generate a facade

- **WHEN** a portable contract contains supported operations
- **THEN** generation produces typed client artifacts whose operations use the HTTP adapter and schema validation

#### Scenario: Reserved operation names

- **WHEN** an operation ID of a standalone generated client is `raw` or `result`
- **THEN** generation rejects the ID because those names belong to the facade

### Requirement: Manage generated artifacts

The artifact layer SHALL manage generated file ownership and provide writes and non-mutating drift checks separately from in-memory generation.

#### Scenario: Detect generated drift

- **WHEN** generated content differs from an existing artifact or the artifact is missing
- **THEN** the check identifies the drift without writing the generated file

### Requirement: Emit OpenAPI from a portable contract

The code generator SHALL be able to produce an in-memory OpenAPI 3.1 YAML document from the portable contract, representing schemas as components and preserving supported operations and responses.

#### Scenario: Emit a discovered contract

- **WHEN** a portable contract is passed to `generateOpenApi` with a title
- **THEN** it produces `openapi.yaml` with info version `1.0.0` without starting the application

### Requirement: Generate contracts for source-backed bindings

`tinfra generate` SHALL discover sources declared on bindings of the exported `tinfra` object and write `.tinfra/<name>/contract.ts`. It SHALL refuse to replace a contract output that is a symbolic link or lacks the binding's Tinfra-generated header. A configured OpenAPI output requires a source. The generated contract can be imported and bound to the resource to provide its typed client.

#### Scenario: Check a source-backed binding

- **WHEN** `tinfra generate --check` processes a source-backed binding
- **THEN** it reports a missing or changed contract or configured OpenAPI output without writing either

#### Scenario: Select a nonexistent source binding

- **WHEN** a caller selects a name that is not a source-backed binding
- **THEN** configuration loading reports an unknown source binding

#### Scenario: A hand-written contract occupies the output path

- **WHEN** generation finds a hand-written `contract.ts` or a symbolic link at the planned output path
- **THEN** it refuses to overwrite it and reports the conflicting path

#### Scenario: A previously generated contract is stale

- **WHEN** a prior contract has the binding's Tinfra-generated header and its content differs from fresh generation
- **THEN** generation replaces it

The contract writer is separate from the manifest-based artifact manager below: it recognizes its own output by the header and does not check it against a manifest.

### Requirement: Protect owned artifact paths

The artifact manager SHALL record generator, dependencies, sources and SHA-256 digests in a versioned manifest. It SHALL refuse to overwrite or remove files not owned by the previous manifest or whose content no longer matches it, and reject manifests owned by another generator. Paths SHALL stay beneath a real output directory and reject traversal, symbolic links and non-file targets. Writes use temporary files and rename per file, not a transaction over the entire output set.

#### Scenario: An owned artifact was edited

- **WHEN** a generated file has been modified since the previous manifest
- **THEN** writing fails without overwriting or deleting that file

#### Scenario: An obsolete owned artifact remains

- **WHEN** a previously owned, unchanged file is absent from the new generation plan
- **THEN** check mode reports it as drift without deleting it and write mode removes it

#### Scenario: A path escapes the output root

- **WHEN** a generated path contains traversal or encounters a symbolic link
- **THEN** the artifact manager rejects it rather than writing through it

### Requirement: Preserve source authority and generated OpenAPI ownership

Static generation SHALL NOT start managed services. The optional CLI OpenAPI output SHALL be project-relative, reject symbolic links and refuse to overwrite a file without its Tinfra-generated header. This output is distinct from the artifact manifest manager and does not imply ownership of an imported OpenAPI source.

#### Scenario: A handwritten OpenAPI file exists at the output

- **WHEN** configured OpenAPI output points to a file without the generated header
- **THEN** Tinfra refuses to overwrite it

#### Scenario: Check generated outputs

- **WHEN** a generated artifact or manifest is missing, changed or obsolete
- **THEN** the artifact check reports sorted drift without rewriting files

Evidence: [ADR 0003](../../../docs/decisions/0003-http-contract-vertical-slice.md), [ADR 0005](../../../docs/decisions/0005-extensible-compiler.md), [artifact manager](../../../packages/tinfra/src/artifacts/artifacts/manage.ts), [artifact tests](../../../packages/tinfra/test/artifacts/codegen/artifacts/manage.test.ts), [binding preparation](../../../packages/tinfra/src/project/generation/prepare.ts), [OpenAPI output](../../../packages/tinfra/src/project/generation/openapi.ts). The manifest is not a guarantee of transaction-wide atomicity.

### Requirement: Import static Protobuf descriptors

The compiler SHALL import a local Protobuf FileDescriptorSet, including its transitive dependencies, into a versioned portable gRPC contract without starting a service or requiring network access. ADR 0005 and TINFRA-SPECIFICATION §6 apply; existing HTTP requirements remain unchanged.

#### Scenario: Import a unary method

- **WHEN** a local descriptor set contains a supported unary service method and its message dependencies
- **THEN** the resulting contract preserves the method identity and request and response message structure

#### Scenario: Import streaming methods

- **WHEN** a local descriptor set contains server-streaming, client-streaming or bidirectional-streaming methods, whether or not they are selected
- **THEN** the resulting contract records each method with its streaming kind and its request and response message structure

#### Scenario: Preserve supported wire semantics

- **WHEN** a descriptor contains supported field numbers, message references, scalar types, presence, oneof or enum values
- **THEN** the portable contract preserves those distinctions

#### Scenario: Reject an unsupported selected method

- **WHEN** generation selects an unknown method or a method with an unsupported message feature
- **THEN** it fails with a diagnostic identifying the affected method or field rather than emitting a misleading client

#### Scenario: Detect a missing imported descriptor

- **WHEN** a referenced file or message descriptor is absent
- **THEN** import fails with an actionable diagnostic and does not start a service

### Requirement: Generate reproducible gRPC bindings

The generator SHALL produce typed client bindings for unary, server-streaming, client-streaming and bidirectional-streaming methods, and compatible codecs, from supported portable contracts. Identical descriptor bytes, pinned tool versions and options SHALL yield deterministic artifacts. Generation and drift checking SHALL use the owned-artifact protections of the existing artifact manager, and check mode SHALL NOT mutate files or start services.

#### Scenario: Preserve numeric and presence semantics

- **WHEN** a supported descriptor contains 64-bit integers, optional scalar fields or a oneof
- **THEN** generated types and codecs preserve their values and distinguish the presence cases defined by Protobuf without lossy JavaScript number conversion

#### Scenario: Bind each method kind

- **WHEN** a descriptor set contains unary and streaming methods
- **THEN** each generated binding is the `bind` of the runtime client imported from `tinfra`, applied to the descriptor method, so a unary method exposes `call()` and a streaming method exposes `open()`, both typed by the descriptor

#### Scenario: Generate streaming bindings

- **WHEN** a descriptor set contains a bidirectional-streaming method
- **THEN** generation succeeds and the generated client binds that method so `open()` returns the stream handle with message types derived from the descriptor

#### Scenario: Detect drift without writing

- **WHEN** an owned generated binding is missing, edited or differs from the planned output
- **THEN** check mode reports drift without rewriting files

### Requirement: Coordinate project-wide generation

The CLI and programmatic callers SHALL use the same `tinfra` operations, `generateProjects` and `checkProjects`, which derive one project plan from source-adapter and resource/importer capabilities without a separate user-maintained registry. Only generators plannable and checkable from local inputs participate. Public planning, checking and writing SHALL remain Promise-based. TINFRA-SPECIFICATION §§6.3–6.4, 8.3 and 10.5 and ADR 0005 apply.

#### Scenario: Plan source and resource capabilities before writes

- **WHEN** a project configures generators contributed by source adapters and resources or importers
- **THEN** Tinfra derives one deterministic plan without a second user-maintained registry and reports unsupported types, missing or invalid dependencies, cycles, duplicate destinations, and detectable ownership conflicts before writing any output

### Requirement: Keep database introspection explicit

Database schema introspection SHALL remain explicit through `tinfra introspect` because it reads a live database. `tinfra generate --check` SHALL NOT acquire resources to introspect or refresh database schemas.

#### Scenario: Database introspection remains explicit

- **WHEN** a project has a database resource with a schema that can be introspected
- **THEN** project generation and `--check` do not acquire that resource or run introspection; the user must invoke `tinfra introspect` explicitly

### Requirement: Preflight deterministic generation

Each generator SHALL declare a stable identity, kind, outputs, and explicit dependency identities; dependencies SHALL NOT be inferred from resource or runtime graphs. Planning SHALL resolve types and dependencies deterministically and validate unsupported types, missing or invalid dependencies, cycles, destinations, and detectable ownership conflicts before writing.

#### Scenario: Dependencies are explicit

- **WHEN** generators depend on other generator outputs
- **THEN** they declare those generator identities explicitly, and Tinfra does not infer generation dependencies from resource references or runtime ordering

#### Scenario: Compose contributes local infra generation

- **WHEN** a configured Compose importer contributes static infra generation
- **THEN** it joins the project plan without starting Compose services; with one input file having an unambiguous basename, that basename supplies the output name, while multiple input files, an ambiguous basename, or a collision with another planned output requires an explicit name in `compose(..., { name })`

#### Scenario: Compose output name is explicit when needed

- **WHEN** Compose generation cannot infer one unambiguous output name or its inferred output collides with another planned output
- **THEN** planning fails before writes with a diagnostic requesting an explicit Compose name; it does not choose `stack`, overwrite another output, or resolve the collision arbitrarily

#### Scenario: Compose honors the shared output root

- **WHEN** a Compose generator has an explicit or inferred name
- **THEN** it writes or checks `<effective-output-root>/<name>/infra.ts`, using the CLI output root before the project default and preserving `.tinfra/<name>/infra.ts` when neither is configured

#### Scenario: Standalone generation executes the coordinated plan

- **WHEN** `tinfra generate` is invoked
- **THEN** it plans and executes all configured local project generators while preserving existing source and resource selection behavior

#### Scenario: Generation before tests stops on failure

- **WHEN** the approved `tinfra test --generate` option is requested and planning or any generation write fails
- **THEN** Tinfra reports the failure and partial result and starts neither test resources nor tests

#### Scenario: A write fails after earlier outputs succeed

- **WHEN** a generator write fails after earlier planned outputs were written
- **THEN** Tinfra identifies the failed output and reports which planned outputs were written or remain, stops further generation, and makes no transaction-wide atomicity or rollback claim

### Requirement: Resolve one output root across generators

All generators SHALL share one effective output root: CLI override first, project-configured default next, and existing per-generator paths otherwise. Resolve it from the project root, reject traversal and symlink escape, and use the same root and plan for generation and `--check`. Keep each writer's ownership protections; do not imply new manifest ownership or stronger protection where a source writer provides none.

#### Scenario: CLI output root overrides project default

- **WHEN** the project configures an output root and the CLI supplies an output-root override
- **THEN** every generator uses the CLI root, and `--check` resolves that same root and planned outputs

#### Scenario: Output root defaults to project configuration

- **WHEN** the CLI supplies no output-root override and the project configures an output root
- **THEN** all generators use that configured root consistently

#### Scenario: No shared output root is configured

- **WHEN** neither a CLI override nor a project output root is present
- **THEN** each generator retains its existing default output paths

#### Scenario: Output path escapes the project root

- **WHEN** output-root resolution encounters traversal or a symbolic-link escape
- **THEN** generation and `--check` reject it without writing

#### Scenario: Standalone Compose output is independent of project configuration

- **WHEN** `tinfra compose` is invoked to write or check a named stack
- **THEN** `--output <path>` selects the root for both operations, `.tinfra` remains the fallback when omitted, and the standalone command does not load or evaluate `tinfra.config.ts`

### Requirement: Keep checks offline and live observation consent-gated

`--check` SHALL inspect local artifacts without mutation, app/browser startup, observation or discovery network requests, and SHALL NOT claim current live drift from missing or stale evidence. Static generation SHALL NOT start apps or browsers. Live observation during generation requires existing-policy consent after the command, fixed port, bounds and risks are presented; the request flag is not consent. Non-interactive execution fails closed without an existing approved allow policy.

#### Scenario: Check remains local and non-mutating

- **WHEN** `tinfra generate --check` runs with generators that can use live observation
- **THEN** it checks local inputs and artifacts only, leaves outputs unchanged, starts no application or browser, makes no discovery-generated network requests, and reports missing or unknown live evidence without claiming current live coverage

#### Scenario: Static generation needs no live observation

- **WHEN** configured generation can be planned from local inputs
- **THEN** generation completes without starting an application or browser

#### Scenario: Live observation is needed during generation

- **WHEN** a user explicitly requests generation that requires live observation
- **THEN** Tinfra presents the exact configured command, fixed port, bounds, and effects and privacy risks, obtains existing-policy consent before any application or browser startup, and uses no other command or port

#### Scenario: A generation flag is not consent

- **WHEN** a generation request includes the generation-before-test option but live observation is needed
- **THEN** Tinfra does not start an application or browser until consent is obtained, and non-interactive execution fails closed unless an existing approved allow policy applies

### Requirement: Publish a fresh artifact set without replacing an existing destination

This requirement is implemented. For a fresh output directory, Tinfra SHALL prepare the complete artifact set and ownership manifest before making the final path visible. Publication SHALL NOT replace a destination created by another actor. If no-replace publication is unavailable, Tinfra SHALL fail closed with an actionable diagnostic. Existing path-containment and symbolic-link protections remain in force.

#### Scenario: Another actor creates the destination before publication

- **WHEN** another actor creates the final output path after preparation begins but before publication
- **THEN** publication fails without replacing or deleting that path or its contents

#### Scenario: The filesystem cannot publish without replacement

- **WHEN** the required no-replace operation is unsupported by the destination filesystem
- **THEN** Tinfra reports that publication is unsupported and leaves any existing destination unchanged

#### Scenario: An explicit fresh-publication caller encounters an existing directory

- **WHEN** a caller uses `writeNewArtifacts` and the final path exists or appears during publication
- **THEN** the operation fails without writing into or replacing that path, including when it is an empty directory

### Requirement: Recover interrupted fresh artifact publication without adopting files

This requirement is implemented. For an initially absent destination, process termination or write failure before publication SHALL leave the final path absent or containing a complete published set. A subsequent attempt SHALL be able to publish if that path remains absent. Tinfra SHALL preserve ambiguous temporary state; matching names or contents alone SHALL NOT establish ownership. This requirement concerns process interruption, not power-loss durability.

#### Scenario: A process stops while preparing a fresh set

- **WHEN** generation is interrupted before the prepared set is published and no other actor creates the final destination
- **THEN** a subsequent attempt can publish the complete set without deleting or adopting an unowned destination

#### Scenario: An existing directory is supplied to the artifact manager

- **WHEN** a caller supplies a directory that already exists, including an empty directory
- **THEN** the artifact manager retains its existing ownership and write behavior and does not claim that fresh-publication guarantees apply

#### Scenario: A partial saved-observation destination predates this protocol

- **WHEN** the saved-observation restoration finds an existing incomplete destination without verifiable ownership
- **THEN** restoration preserves it and reports a conflict rather than treating it as its own interrupted publication

### Requirement: Keep existing-output update guarantees explicit

This requirement is implemented. The fresh-publication protocol SHALL NOT be represented as transaction-wide atomicity for updates or removals within existing artifact sets. Any stronger concurrent-update guarantee SHALL require a separately specified and verified mechanism; repeated hash checks and locks observed only by cooperating processes SHALL NOT be described as protection against arbitrary concurrent writers. Existing drift checks remain non-mutating.

#### Scenario: An existing artifact set is updated

- **WHEN** generation updates a previously owned output directory
- **THEN** Tinfra applies the existing ownership and drift protections without claiming that the whole update is an atomic transaction

### Requirement: Generate a project contract from OpenAPI documents

A binding SHALL accept `source: { kind: 'openapi', files, roots?, ignore?, limits? }`, and `tinfra generate` SHALL import each file as an OpenAPI document under the roots, join them into one contract, and write and check `.tinfra/<name>/contract.ts` like any discovered source.

#### Scenario: Several documents, one binding

- **WHEN** a source lists several files that reference a common document
- **THEN** their operations and schemas make one contract, and a shared schema or document counts once

#### Scenario: A name or content clash

- **WHEN** two documents define the same operation id, or one schema id with different content
- **THEN** generation fails naming both documents

#### Scenario: Stale after a referenced document changes

- **WHEN** a document under the roots that the files reference changes
- **THEN** `generate --check` reports the contract as stale

#### Scenario: Reject what the source does not ignore

- **WHEN** a document carries `security`, response headers or `x-*` and the source does not list them in `ignore`
- **THEN** generation fails naming the file and the unsupported field

### Requirement: Emit service schemas once

A generated service contract SHALL declare each schema once, in a shared interface that its operations reference, and SHALL keep in its runtime manifest only the keywords that validate.

#### Scenario: Many operations, one schema

- **WHEN** several operations use the same schema
- **THEN** its type appears once in the generated file and each operation points at it

#### Scenario: Descriptions stay in the types

- **WHEN** a schema has a description
- **THEN** the generated types keep it and the manifest does not, while a property named `description` stays in the manifest

### Requirement: Import scalar query parameters with explode false

The OpenAPI importer SHALL accept `explode: false` on a query parameter whose resolved schema is a scalar, and omit `explode` from the portable parameter because the wire form is the same. It SHALL reject `explode: false` on an array query parameter, because the client does not write comma-separated query lists, and SHALL keep rejecting a non-boolean `explode` or a `style` other than `form`.

#### Scenario: Scalar with explode false

- **WHEN** a query parameter with `explode: false` has a string, integer, number or boolean schema, directly or through `$ref`
- **THEN** generation succeeds and the client sends the value as `name=value`

#### Scenario: Array with explode false

- **WHEN** a query parameter with `explode: false` has an array schema, directly or through `$ref`
- **THEN** generation fails saying that `explode: false` is supported only for scalars

### Requirement: Compile TypeSpec documents of an OpenAPI source

The OpenAPI importer SHALL compile a `.tsp` file with the `@typespec/compiler` and `@typespec/openapi3` that the file resolves, without downloading them, and import the resulting OpenAPI 3.1 document without writing it. The file MUST describe one service without versions. A source with a `.tsp` file SHALL NOT use the discovery cache.

Compiling runs the libraries the project imports, which are trusted like its configuration.

#### Scenario: Generate from TypeSpec

- **WHEN** `source.files` names a `.tsp` file and the project has the compiler installed
- **THEN** `tinfra generate` writes the contract of the compiled document, resolving its relative `$ref` next to the `.tsp` file

#### Scenario: File that does not compile

- **WHEN** compiling reports an error
- **THEN** generation fails with the compiler diagnostics

#### Scenario: Compiler not installed

- **WHEN** the file cannot resolve `@typespec/compiler` or `@typespec/openapi3`
- **THEN** generation fails naming the missing package

#### Scenario: A compiled input changes

- **WHEN** an imported `.tsp` file or the installed compiler changes after generation
- **THEN** the next check compiles again and reports the stale contract

#### Scenario: Cancelled or endless compilation

- **WHEN** generation is aborted, or compiling takes more than 60 seconds
- **THEN** the compiler process is killed and generation fails with the abort reason or a time limit message
