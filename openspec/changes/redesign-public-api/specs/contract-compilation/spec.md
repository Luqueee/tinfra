# Proposed 1.0 delta: generated contracts ([D01, D05, D23](../../plan.md), ADRs 0003, 0005–0007, 0018–0019)

## MODIFIED Requirements

### Requirement: Generate HTTP clients

The generator SHALL turn a portable contract into typed metadata and validators for the manual HTTP runtime, preserving schema semantics. Emission SHALL NOT read framework source or start services. Artifacts SHALL use public entries. A project contract module SHALL need only `tinfra` at run time, which owns its validators; standalone artifacts SHALL declare `tinfra` and `ajv@8.17.1`. Neither SHALL have a runtime generator dependency, a second transport or a separate result policy.

#### Scenario: Generate a facade

- **WHEN** a supported operation with path, query, header or body schemas and multiple statuses is emitted for a standalone consumer and for a project
- **THEN** the two artifacts expose the same contract to `http.client` or `http.bind`, and the same structured inputs, transformations, status narrowing, empty responses, validation and cancellation as a compatible manual contract

#### Scenario: Reserved operation names

- **WHEN** a supported document uses operation IDs `raw`, `result`, `get`, `request`, `transport` or `then`
- **THEN** emission does not reserve those names for client helpers and the corresponding operation objects work without promise assimilation; duplicate IDs still fail

### Requirement: Generate contracts for source-backed bindings

`source` SHALL remain authoritative for generation and drift checks. Publish each HTTP binding's public contract module under the effective output root (`.tinfra` by default) and any configured, project-owned OpenAPI output, which requires a source. Other emitted files, including any `contract.ts`, are internal. The contract SHALL work with `http.bind` without its configuration importing it. A symbolic link, or a file without the binding's Tinfra-generated header, SHALL NOT be replaced.

#### Scenario: Check a source-backed binding

- **WHEN** check mode sees a missing or changed contract or OpenAPI output
- **THEN** it reports the affected paths without writing either, invoking application code for discovery or starting a service

#### Scenario: Select a nonexistent source binding

- **WHEN** selection names an unknown source binding
- **THEN** configuration loading reports it rather than generating an unrelated binding

#### Scenario: A hand-written contract occupies the output path

- **WHEN** generation finds a hand-written file or a symbolic link at a planned public contract path
- **THEN** it refuses to overwrite it and reports the conflicting path

#### Scenario: A previously generated contract is stale

- **WHEN** a prior public contract module has the binding's Tinfra-generated header and its content differs from fresh generation
- **THEN** generation replaces it

#### Scenario: Generate from the final configuration on a clean checkout

- **WHEN** the committed configuration already declares the source and its managed client, local source inputs are present, and neither generated files nor caches exist
- **THEN** the configuration loads and type-checks as written, and `tinfra generate api` and the equivalent SDK operation can produce the HTTP contract without configuration edits, stubs, a previous build or a running service
- **AND** after generation, consumers see the inferred operations and validators

#### Scenario: Delete and regenerate with no edits

- **WHEN** all owned outputs are removed from that checkout and generation is repeated, then a source operation changes and generation runs again
- **THEN** identical inputs reproduce identical artifacts, the changed source updates runtime and inferred operations together, and configuration bytes are unchanged throughout

### Requirement: Generate reproducible gRPC bindings

From supported portable contracts, the generator SHALL produce typed service and message descriptors and codecs for unary and all three streaming modes, usable by `grpc.client` and `grpc.bind`. Identical bytes, pinned tools and options SHALL yield deterministic artifacts. Generation and drift checks SHALL protect owned paths; check mode SHALL NOT write files or start services.

#### Scenario: Preserve numeric and presence semantics

- **WHEN** a supported descriptor contains 64-bit integers, optional scalar fields or a oneof
- **THEN** types and codecs preserve values and distinguish presence cases without lossy JavaScript number conversion

#### Scenario: Bind each method kind

- **WHEN** a descriptor set includes unary and streaming methods
- **THEN** the runtime imported from `tinfra/protocols` binds the proper method descriptor and exposes unary `call` and `result` or streaming `open`, typed by the descriptor, without requiring the user to index a generated table by a fully qualified string

#### Scenario: Generate streaming bindings

- **WHEN** a descriptor set contains a bidirectional-streaming method
- **THEN** the emitted service can open a handle whose input and output messages are derived from that method and whose actual service name is preserved on the wire

#### Scenario: Detect drift without writing

- **WHEN** an owned generated binding is missing, edited or differs from the planned output
- **THEN** check mode reports drift without rewriting files

### Requirement: Generate a project contract from OpenAPI documents

A binding SHALL accept `source: { kind: 'openapi', files, roots?, ignore?, limits? }`, and `tinfra generate` SHALL import each file as an OpenAPI document under the roots, join them into one contract, and write and check the binding's public contract module like any discovered source. OpenAPI sources SHALL NOT reuse a directory-fingerprint discovery cache: generation and checks SHALL each import the document graph reachable from `files` at that moment, under the same rules.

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

#### Scenario: A reachable input changes without an obvious trace

- **WHEN** a transitively referenced document changes, whatever its file extension, or a referenced symbolic link is redirected to different content, even with unchanged size and modification time
- **THEN** the next check reports the contract as stale and the next generation emits the new content

#### Scenario: A referenced path is no longer valid

- **WHEN** a referenced document is missing or now resolves outside the roots
- **THEN** generation and checks fail naming it instead of using an earlier cached contract

### Requirement: Coordinate project-wide generation

The CLI and programmatic callers SHALL use the same `tinfra/project` operations, `generateProjects` and `checkProjects`, which derive one project plan from source-adapter and resource/importer capabilities without a separate user-maintained registry. Only generators plannable and checkable from local inputs participate. Public planning, checking and writing SHALL remain Promise-based. TINFRA-SPECIFICATION §§6.3–6.4, 8.3 and 10.5 and ADR 0005 apply.

#### Scenario: Plan source and resource capabilities before writes

- **WHEN** a project configures generators contributed by source adapters and resources or importers
- **THEN** Tinfra derives one deterministic plan without a second user-maintained registry and reports unsupported types, missing or invalid dependencies, cycles, duplicate destinations, and detectable ownership conflicts before writing any output

### Requirement: Publish a fresh artifact set without replacing an existing destination

For a fresh output directory, Tinfra SHALL prepare the complete artifact set and ownership manifest before making the final path visible. Publication SHALL NOT replace a destination created by another actor. If no-replace publication is unavailable, Tinfra SHALL fail closed with an actionable diagnostic. Existing path-containment and symbolic-link protections remain in force.

#### Scenario: Another actor creates the destination before publication

- **WHEN** another actor creates the final output path after preparation begins but before publication
- **THEN** publication fails without replacing or deleting that path or its contents

#### Scenario: The filesystem cannot publish without replacement

- **WHEN** the required no-replace operation is unsupported by the destination filesystem
- **THEN** Tinfra reports that publication is unsupported and leaves any existing destination unchanged

#### Scenario: An explicit fresh-publication caller encounters an existing directory

- **WHEN** a caller uses `artifacts.writeNew` and the final path exists or appears during publication
- **THEN** the operation fails without writing into or replacing that path, including when it is an empty directory

## REMOVED Requirements

### Requirement: Compile TypeSpec documents of an OpenAPI source

**Reason:** TypeSpec is its own source kind (D23). "Compile a TypeSpec source" keeps every guarantee.

**Migration:** Replace `{ kind: 'openapi', files: ['main.tsp'] }` with `{ kind: 'typespec', entry: 'main.tsp' }`. A binding that mixed several `.tsp` files imports them from one TypeSpec entry; one that mixed `.tsp` and OpenAPI files becomes two bindings.

## ADDED Requirements

### Requirement: Bootstrap without loading generated runtime values

The configuration SHALL load and type-check from authoritative inputs alone: a generated HTTP or gRPC client is declared relative to its binding, with no generated import or caller-supplied type argument. Managed execution SHALL resolve generated values only after successful generation or freshness checks, by project, binding, protocol and effective root (D23, resolved P10).

#### Scenario: Declare a generated client

- **WHEN** a configuration declares generated clients, illustratively with `http.bindGenerated()` and `grpc.bindGenerated({ service, security })`
- **THEN** it loads and type-checks before anything is generated; these spellings are not final

#### Scenario: Regenerate after a contract change

- **WHEN** contracts are generated or regenerated from changed sources
- **THEN** compatible uses need no source edit
- **AND** former uses of a removed operation become invalid, with no compatibility alias

#### Scenario: Type-check a clean clone

- **WHEN** a clone without generated files loads and type-checks the configuration, then type-checks or runs a test that imports a generated contract
- **THEN** the configuration passes, while the test reports the native TypeScript or runtime missing-module error, and editors offer only declarations that exist
- **AND** after `tinfra generate`, type checking of the unchanged test passes

#### Scenario: An entry was removed or renamed

- **WHEN** a Tinfra command needs a public entry that was deleted, or whose binding was renamed since generation
- **THEN** its own diagnostic names the project, binding, expected path and exact generation command, rather than only a module-resolution error, and creates no stub

#### Scenario: The output is missing or not executable

- **WHEN** `generate --check` or `checkProjects` encounters an absent output or an owned output whose old runtime imports no longer resolve
- **THEN** it reports the affected paths as drift without evaluating that module, writing outputs or caches, contacting a service or falling back to a different root
- **AND** regeneration from the original sources does not execute old output and still enforces the applicable writer's ownership and integrity checks

#### Scenario: Recover a descriptor-backed client independently

- **WHEN** the original descriptor set and dependencies exist but its generated services and codecs do not, and another binding also lacks output
- **THEN** selecting the RPC binding alone regenerates its descriptors and codecs without needing the other binding's output; a typed consumer sees its unary and streaming methods after generation

#### Scenario: A real input is missing

- **WHEN** a user module, declared OpenAPI source or required descriptor is missing, or a destination violates ownership or path policy
- **THEN** the command reports the actual input or destination fault without suppressing module errors, rewriting the configuration or fabricating an empty contract

### Requirement: Publish generated results through stable modules

For each project, generation SHALL publish under its effective output root one public project module, `project.mjs` exporting `project`, and one public entry per contract binding, `contracts/<binding>.mjs` exporting `contract`, as ESM with matching `.d.mts`. Tinfra SHALL NOT claim `#project`, offer other public routes by default or require importing other generated files. These are protected owned outputs of authoritative sources.

#### Scenario: Import the project and one contract

- **WHEN** a consumer that optionally maps `#shop` to the project module and `#shop/*` to the contract modules writes `import { project } from '#shop'` and `import { contract as orders } from '#shop/orders'`
- **THEN** both resolve to the public modules of the effective root with their declarations
- **AND** `project` covers every declared resource with the typed clients and applications available for them, and its module offers no `contract` export
- **AND** a consumer without aliases can import the same two module files by path

#### Scenario: Consume from an installed project

- **WHEN** the public modules, their declarations and everything they import transitively are used under the supported Node, Bun and Vitest versions and type-checked with `Bundler` and `NodeNext` resolution
- **THEN** they work without consumer compilation, another `tsconfig` or a loader

#### Scenario: Keep other files under the root

- **WHEN** a file Tinfra does not own exists beside the public modules
- **THEN** generation does not replace it; owning the public modules grants no right to other files under the root

#### Scenario: Reject invalid use from declarations

- **WHEN** an installed consumer passes invalid operation input or reads an undeclared status under `Bundler` or `NodeNext` resolution
- **THEN** type checking rejects it rather than degrading to an untyped value

#### Scenario: Reuse a pure contract

- **WHEN** a test uses `orders` with `http.merge`, or selects one of its operations for `page.observe` or `http.faults`
- **THEN** the declared statuses and types are reused, and importing the contract acquires no resource and loads no application code or configuration
- **AND** where the operation alone does not identify one route, the author states it explicitly; none is guessed

### Requirement: Isolate bindings in generated modules

Generated runtime values and types SHALL be associated per binding and its dependencies, without a global registry. Unrelated absent or broken output SHALL NOT break loading or type-checking the project module, and generating a selection SHALL write only its outputs and the project view; a run restricted by `only` also selects what those bindings need and every web binding. Concurrent generations SHALL NOT lose each other's entries.

#### Scenario: Generate one binding beside a broken one

- **WHEN** `api` is generated while `billing`'s output is absent or broken
- **THEN** the project module and `api` load and type-check without requiring `billing`'s files, directly or transitively
- **AND** those files are neither rewritten nor revalidated, and their older types are not treated as current

#### Scenario: Rebuild on complete generation

- **WHEN** complete generation runs after a binding was removed or renamed
- **THEN** the project view is rebuilt from the declarations without the former entry

#### Scenario: A binding was never generated

- **WHEN** selective generation leaves `billing` without a contract or types
- **THEN** the project view exposes no typed, invented or permissive `billing` operation

#### Scenario: Generate selections at the same time

- **WHEN** `api` and `billing` are generated concurrently and both succeed
- **THEN** the resulting project view contains both

#### Scenario: Two projects use the same binding name

- **WHEN** two projects in one package, each with its own output root, declare `api` with different contracts
- **THEN** each project's modules keep their own types and neither replaces the other's outputs

#### Scenario: Two projects claim the same view

- **WHEN** two projects resolve to the same output root and would write its project module
- **THEN** preflight rejects the conflict naming both owners and overwrites nothing

### Requirement: Keep one output root and contract identity

A selected `--output` root SHALL apply to every step of the command, including declarations, checks and execution. Execution SHALL accept only modules of the expected project, binding, protocol and root and fail closed otherwise. A process SHALL NOT use a stale cached ESM module, direct or transitive, after regeneration.

#### Scenario: Override the output root for one command

- **WHEN** `--output` selects a root other than the one package aliases, an editor or `tsc` resolve
- **THEN** the command does not promise to retarget those aliases or resolutions

#### Scenario: Resolve one root and one contract identity

- **WHEN** a CLI output override differs from the configured root and `.tinfra` contains another contract for the same name
- **THEN** planning, checking and execution use only the selected project's effective root and matching binding, with no silent fallback to the other contract, its cached module or declarations

#### Scenario: Files of an earlier generator

- **WHEN** the folder of a binding has a manifest of another generator, such as one from an earlier version of Tinfra
- **THEN** generation writes nothing and the error names the folder and says to delete it and generate again

#### Scenario: Include a project that has its own output root

- **WHEN** a project adds another one with `include(prefix, project)` and each has an output root
- **THEN** the bindings of the included project read their generated files from the root of the project that includes it, in every kind of session

#### Scenario: An alias still points to another root

- **WHEN** a package alias or condition, a `tsconfig` `paths` entry or a Vite alias resolves a public import outside the selected root
- **THEN** the managed run fails before acquiring resources and names the conflicting destinations

#### Scenario: Regenerate inside a live process

- **WHEN** a module imported by a contract changes through regeneration after the process already loaded it
- **THEN** the process loads the new graph or fails asking for a new process, without executing the old module as the new contract

### Requirement: Compile a TypeSpec source

A binding SHALL accept `source: { kind: 'typespec', entry, roots?, ignore?, limits? }`. Tinfra SHALL compile `entry` with the `@typespec/compiler` and `@typespec/openapi3` it resolves, without downloading, and import the OpenAPI 3.1 result without writing it. The entry MUST describe one service without versions. Its libraries run, trusted like configuration. It SHALL NOT use the discovery cache. An `openapi` source that names a `.tsp` file SHALL fail and name this kind.

#### Scenario: Generate from TypeSpec

- **WHEN** `source.entry` names a `.tsp` file and the project has the compiler installed
- **THEN** `tinfra generate` writes the contract of the compiled document, resolving its relative `$ref` next to the `.tsp` file

#### Scenario: Several modules, one entry

- **WHEN** `entry` imports other `.tsp` modules, or packages that the project has installed
- **THEN** one contract covers all of them, and the binding lists only `entry`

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

#### Scenario: The old form

- **WHEN** an `openapi` source lists `main.tsp`
- **THEN** generation fails and names `{ kind: 'typespec', entry }`

### Requirement: Review sources uniformly before emission

Each source SHALL declare its format explicitly. Framework adapters SHALL analyze a concrete selection of operation IDs, methods and paths; a project MAY omit the list only if the adapter can derive that complete selection without ambiguity. External adapters SHALL extend the same port with the same guarantees.

#### Scenario: Keep the canonical selection limits

- **WHEN** a framework source omits a method or the operation list
- **THEN** no evidence limit is relaxed, and the canonical selection rules and optional method with its `POST` default (ADRs 0006–0007, source discovery) hold until reviewed and amended

#### Scenario: Diagnose a selected operation

- **WHEN** static discovery, used without a project or running application, cannot prove a selected operation's schema
- **THEN** it reports a diagnostic naming the source, the operation where known and the unsupported or unproven construct, and returns no permissive contract

#### Scenario: Transform before emission

- **WHEN** a transformation of the portable contract is applied before emission
- **THEN** generation and checks apply it identically, preserve provenance and validate its result like an import

#### Scenario: A transformation breaks the contract

- **WHEN** a transformation yields duplicate operation IDs or otherwise invalid portable data
- **THEN** generation and checks fail with a diagnostic and no output is written

### Requirement: Report source failures through one error

A framework source that cannot be read or analyzed SHALL fail with `SourceError` from `tinfra/codegen`, carrying the source `kind`, a stable `code` and the message. It replaces one error class per framework. A third-party adapter SHALL use the same class with its own `kind`.

#### Scenario: Tell frameworks apart

- **WHEN** a caller catches a failure of an Express or a Gin source
- **THEN** both are `SourceError`, `kind` names the framework and `code` names the same failure in snake_case, for example `invalid_operation`

#### Scenario: A custom source fails

- **WHEN** an adapter outside Tinfra reports a failure with its own `kind`
- **THEN** the same `catch` handles it, and Tinfra exports no new error class

### Requirement: Distinguish portable compilation from runtime composition

The code generation capability SHALL keep offline import, portable contract assembly, artifact planning, writing and drift checks distinct from `http.merge` of executable contracts. User code consuming generated HTTP or gRPC contracts SHALL NOT require the original source framework or a compiler to make a call.

#### Scenario: Combine a generated contract with an extra manual operation

- **WHEN** an author adds a disjoint test-only manual operation with `http.merge` to a generated contract
- **THEN** the merged client retains both sets of inferred operations, and neither the owned file nor the external source document is rewritten
