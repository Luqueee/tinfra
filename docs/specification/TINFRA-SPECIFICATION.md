# Tinfra — Product and Engineering Specification

**Version:** 0.1.0-draft.1 (document version, not a package release)  
**Date:** 2026-12-03  
**Status:** Engineering and product direction; implementation baseline proposed for maintainer approval
**Audience:** Maintainers, contributors, coding agents and adapter authors  
**Canonical language:** English

> Declare anything. Test everything. Adopt only what you need.

## 0. How to use this specification

This document consolidates the product vision, developer experience, architectural design, type system, module and export policy, naming conventions, repository enforcement, testing and release process discussed for Tinfra. It supersedes the earlier vision, design-direction and engineering-architecture discussion drafts where they conflict. It does not claim to reconstruct the lost temporary conversation.

The canonical description of **current implemented behavior** is the capability specifications under [`openspec/specs/`](../../openspec/specs/). This document retains all engineering requirements, product vision, proposed design and roadmap, including all section anchors. An omitted requirement is not waived: its original status and phase still apply. Examples and phase requirements are not evidence that a capability exists. When a capability spec and an applicable requirement or accepted ADR appear to conflict, stop and resolve the discrepancy against the approved decision, implementation and tests; do not silently weaken either. An OpenSpec capability does not approve an architecture, public API or policy exception.

Section inventory: §§1–5 cover vision, positioning, adoption, experience and ownership; §§6–11 cover contracts, runtime, testing, extensibility, types and security; §§12–19 cover repository architecture and engineering policy; §§20–22 cover testing, distribution and contributor practice; §§23–24 cover the roadmap, gates and open decisions. These sections remain intact to preserve requirements and references. For shipped capability details start with `openspec/specs/`; absence there does not establish that a feature is implemented or forbidden.

The capability inventory covers HTTP clients, contract compilation, source discovery, local projects, environment lifecycle, container and Compose infrastructure, and database introspection. These specifications document evidenced behavior, not an exhaustive equivalence mapping of every sentence in this document or every implementation detail. Broader adaptive verification, replay, semantic identity, distributed evidence, additional protocols, and other roadmap claims have not been established as current behavior merely by this migration. Engineering, security, testing, release and future-facing requirements remain normative here and in the applicable policies and ADRs with their original phase and approval status. An omitted detail requires evidence before adding a current-behavior requirement.

### Requirement ownership

The following index keeps the original requirements and their section anchors discoverable; it does not change their status or claim that future behavior is implemented. Read the referenced baseline sections as well as the capability spec when changing an area.

| Baseline sections | Scope and destination                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §§1–3, 5          | Product principles, adoption, ownership and positioning remain in this document; implemented capability behavior is in `openspec/specs/`.                                                |
| §§4.1–4.9         | Developer experience and illustrative examples remain here; HTTP, project, lifecycle, container and database behavior is in the corresponding capability specs.                          |
| §§6.1–6.4         | Contract authority, IR, generation and drift requirements remain here; implemented import, source discovery and generation behavior is in `contract-compilation` and `source-discovery`. |
| §§7.1–7.4         | Resource graphs, ownership, scopes and isolation requirements remain here; implemented behavior is in `environment-lifecycle`, `local-projects` and `container-infrastructure`.          |
| §§8.1–8.4         | Test model, behavioral contracts, evidence, replay and adaptive selection remain here with their phase status; runner behavior is in `environment-lifecycle`.                            |
| §9                | Extensibility and adapter requirements remain here and in accepted ADRs; implemented source adapters and engines are in their capability specs.                                          |
| §§10.1–10.5       | Type ownership, inference, semantic identities and dataflow requirements remain here; supported HTTP validation and representations are in `http-client`.                                |
| §11               | Security and operational requirements remain here and in approved policy; supported HTTP, discovery and resource boundaries are recorded in their capability specs.                      |
| §§12–19           | Architecture, modules, naming, imports, structural limits, Effect, TypeScript and enforcement remain here and in `tooling/policies/`.                                                    |
| §§20–22           | Test strategy, performance, CI, distribution and contributor requirements remain here and in approved policy; OpenSpec does not replace these checks.                                    |
| §§23–24           | Phase gates, roadmap, baseline decisions and open validations remain here and in applicable ADRs, not as claims of shipped behavior.                                                     |

**MUST**, **MUST NOT**, **SHOULD** and **MAY** describe requirements, prohibitions, recommended defaults and permitted options respectively. Mandatory requirements apply to the relevant implemented phase, not to features that do not yet exist. Illustrative TypeScript APIs describe desired behavior; they are not existing or frozen signatures. Package names and import paths are design targets, subject to availability and distribution validation.

The maintainer's stated direction is TypeScript-first infrastructure declarations and tests, language-independent systems under test, optional contract generation, progressive adoption, a scalable modular design and mechanically enforced engineering conventions. Bun, Effect 4, Oxlint and Oxfmt are the working stack. Numerical limits, package boundaries and remaining implementation details in this document are proposed baseline decisions, not independently confirmed historical decisions. Section 24 records validation gates and open decisions. A coding agent MUST NOT reinterpret an open decision as permission to silently introduce a conflicting architecture.

### Reading order

| Task                           | Required sections |
| ------------------------------ | ----------------- |
| Understand the product         | 1–5               |
| Implement a capability         | 6–12, 14–19       |
| Add a package or module        | 12–16, 19         |
| Change public types or exports | 10, 15–18, 20     |
| Change build, CI or publishing | 19–22             |
| Start implementation           | 23–24             |

## 1. Product definition

Tinfra is a modular, declarative, contract-driven infrastructure testing toolkit for TypeScript. It allows developers to describe existing or ephemeral APIs, databases, web applications, processes, message brokers and other infrastructure as code, derive or declare their contracts, obtain typed clients, and verify how the components behave together.

Tinfra is intended to make infrastructure tests as approachable as ordinary TypeScript tests while retaining explicit control over provisioning, isolation, transport behavior, semantic types, assertions, dependencies and diagnostic evidence.

The primary authoring language is TypeScript. Applications under test MAY use any language or framework. A Go backend, a Java gRPC service, a Python worker and a browser frontend MUST NOT need a Tinfra server SDK solely to be tested through supported interfaces.

### 1.1 Product principles

- **Declarative infrastructure, programmable tests.** Describe resources and contracts separately from actions that use them.
- **Progressive adoption.** Raw clients, manual definitions, imported contracts, resource management and test execution are independently useful capabilities. Code generation and a proprietary runner are never mandatory for basic use.
- **Inference-first DX.** Preserve precise types and meaningful IDE completion without unnecessary explicit generics.
- **Contract reuse.** Existing authoritative OpenAPI, Protobuf and other supported descriptions are not duplicated by hand unless the user chooses to do so.
- **Protocol fidelity.** Share common abstractions without pretending that HTTP, gRPC streaming, SQL and messaging have identical semantics.
- **Infrastructure awareness.** Make ownership, dependencies, readiness, lifecycle, isolation and evidence first-class concepts.
- **Effect-first, not Effect-only.** Use Effect internally where it adds value. Keep pure computations simple and the default public API familiar to TypeScript users.
- **Local-first and CI-friendly.** No mandatory hosted service, telemetry account or central control plane.
- **Explicit trust.** No automatic destructive testing of external targets, silent contract acceptance or unreviewed privilege expansion.
- **Scale without mandatory complexity.** A small project does not pay the installation, execution or learning cost of advanced capabilities it never uses.

### 1.2 Users and success criteria

Primary users are backend developers, full-stack developers and infrastructure/platform teams integrating tests into existing projects. The initial benchmark user has a running HTTP service, optionally an OpenAPI file, and wants a useful assertion without replacing their existing test runner.

Targets to validate (not achieved benchmarks): first meaningful test in under five minutes on a prepared local project; zero backend modifications for basic external HTTP/gRPC testing; zero required cloud services; deterministic generation from pinned static sources; explicit reproducible inputs and redacted diagnostics on failure; resource cleanup on ordinary completion, failure and cancellation; lower setup/maintenance effort than representative combinations of standalone tools. Quantify onboarding time, configuration size, duplicate code, import/startup cost and diagnostic effort using real users and example repositories.

### 1.3 Scope and non-goals

The long-term toolkit can include raw and typed API clients, contract conformance, compatibility checks, infrastructure fixtures, integration/E2E scenarios, database checks, messaging, browser testing, mocking, property-based and stateful generation, semantic and behavioral verification, trace-based assertions, selective execution, resilience and load-testing integrations.

Tinfra is not a general application framework, ORM, container runtime, universal deployment platform, replacement for all unit-test frameworks, or a claim that arbitrary business correctness can be inferred from an interface schema. Do not build a browser engine, database driver, Protobuf implementation or general load engine if an adequate existing one can be integrated. Native authoring SDKs for other languages, remote worker control planes, arbitrary streaming, broad fault injection and AI assistance are deferred until the local TypeScript experience is validated. AI is not a required component of the engine.

## 2. Competitive positioning and differentiation

The following are reference patterns, not claims that Tinfra has invented their individual techniques or outperforms those tools.

| Existing project                | Established capability / lesson                                 |
| ------------------------------- | --------------------------------------------------------------- |
| Schemathesis / RESTler          | Contract-derived, property-based and stateful API testing       |
| Microcks / Pact                 | API conformance, mocks and consumer/provider compatibility      |
| runn / Venom / Step CI          | Cross-protocol integration scenarios                            |
| Testcontainers                  | Ephemeral resources and lifecycle management                    |
| Encore / Pulumi                 | Declarative resources and typed dependency references           |
| Dagger / Garden                 | Dependency-aware planning, composition and execution            |
| oRPC / openapi-typescript / Buf | Manual contracts, inference and generated clients               |
| Playwright / Vitest             | Fixtures, native test workflows, diagnostics and type testing   |
| Protovalidate / CEL / Arazzo    | Cross-language constraints and operation/dataflow relationships |
| Tracetest / OpenTelemetry       | Distributed trace-based verification                            |

Tinfra's proposed differentiators are their integration under a cohesive TypeScript API: manually declared and imported contracts can coexist; existing clients can be attached without code generation; the same declared service can bind to managed or borrowed environments; identities and wire representations remain distinct; cross-service invariants connect operations and resources; observed evidence enables targeted diagnosis and conservative test selection.

These are hypotheses. Validate them by implementing the same scenario using Tinfra and representative alternatives (at least Testcontainers + Vitest + generated HTTP/gRPC clients, and a multiprotocol runner). Do not advertise unverified uniqueness, demand, performance or coverage.

## 3. Progressive adoption model

Capabilities are orthogonal; this table is not a mandatory sequence. Each capability MUST have a documented minimal dependency footprint and explicit prerequisites. A project may use more than one mode simultaneously.

| Capability                           | User supplies                                            | Tinfra provides                               | Not required                                 |
| ------------------------------------ | -------------------------------------------------------- | --------------------------------------------- | -------------------------------------------- |
| Raw access                           | Target and operation                                     | Transport, response and optional evidence     | Contract, project, generator, managed runner |
| Manual definitions                   | Typed operations and schemas                             | Inference, validation, typed clients          | Code generation, imported spec               |
| Imported contracts                   | Authoritative source                                     | Normalization and optional typed bindings     | Handwritten duplicate interface              |
| Existing clients                     | Client factory or instance with ownership policy         | Integration, lifecycle and opt-in observation | Replacement client or importer               |
| Managed infrastructure               | Resources and references                                 | Planning, acquisition, readiness, cleanup     | Imported contracts or Tinfra runner          |
| Managed testing                      | Tests/scenarios and dependencies                         | Scheduling, fixtures, reports                 | Codegen if contracts are manual              |
| Semantic and behavioral verification | Identities, constraints, relationships, evidence sources | Typed checks and runtime assertions           | AI or complete topology discovery            |
| Adaptive testing                     | Supported contracts, relationships and permissions       | Generated cases and conservative selection    | Distributed execution                        |

The same compatible operation should look the same to a test regardless of whether its contract is handwritten or generated. Raw and existing clients MUST expose limitations instead of falsely claiming validation, coverage or observation of operations they do not describe. Individual operations MAY be adopted without declaring the entire application.

## 4. Developer experience

### 4.1 Installation and entry points

Proposed canonical installation names (verify availability before release):

```sh
bun add -d tinfra
```

The root `tinfra` entry exposes lightweight composition and runtime primitives. Use `tinfra/http`, `tinfra/rpc` and `tinfra/web` for clients, `tinfra/resources` for infrastructure, `tinfra/sources` for importers, `tinfra/artifacts` for generation, and `tinfra/project` for reusable project operations. Runner integrations remain at `tinfra/bun-test`, `tinfra/node-test` and `tinfra/vitest`. Tinfra installs the SDKs and tools needed by its built-in adapters; the root entry does not load them. Installation does not download browsers or modify the operating system. Project-selected Vitest and the platform Go helper keep their separate installation contracts. The `tinfra` executable resolves the matching `@tinfra/cli` version through npm, pnpm or Bun without a mandatory CLI dependency. `@tinfra/kit` is the programmatic agent workflow; `tinfra/contracts` supplies portable models.

Built-in web drivers provision Chromium only on launch if no compatible executable is available. The driver uses its pinned vendor revision, reuses completed caches without network access, and does not install operating-system dependencies. The CLI discloses a possible download before asking for live observation consent. Non-Chromium browsers still require explicit installation.

### 4.2 Raw and manual clients (illustrative)

```ts
import { http } from 'tinfra/protocols';

const api = http.client({ baseUrl: 'http://localhost:8080', contract: {} });
const response = await http.transport(api).get('/health');
// Assert response.status using your own test runner.
```

```ts
import { http } from 'tinfra/protocols';
import { z } from 'zod';

const users = http.define({
  getUser: {
    method: 'GET',
    path: '/users/{id}',
    input: { path: z.object({ id: z.string() }) },
    responses: { 200: z.object({ id: z.string(), name: z.string() }) },
  },
});

const api = http.client({ baseUrl: 'http://localhost:8080', contract: users });
const user = await api.getUser.call({ path: { id: '123' } });
```

The manual path MUST work without the compiler package, file generation or global registration. Third-party schema support is capability-dependent: validation/inference alone does not guarantee serialization, introspection or generation.

### 4.3 Declare a project

`tinfra.config.ts` is the composition root. Its default export is a `tinfra` object: an immutable value built from the root exported by the `tinfra` package with `use`, `bind` and `with` (ADR 0012). Resource factories construct immutable descriptions and typed symbolic references, not running services.

```ts
import { tinfra, ref, service } from 'tinfra';
import { docker, postgres } from 'tinfra/resources';
import { web } from 'tinfra/web';

export default tinfra
  .use(docker()) // capability: where containers run
  .bind('db', postgres({ image: 'postgres:17' }))
  .bind('api', ({ db }) =>
    service({
      command: ['go', 'run', '.'],
      cwd: './backend',
      env: { DATABASE_URL: ref(db, 'url') },
      ready: { type: 'http', path: '/health' }, // the process prints `TINFRA_READY <url>`
    }),
  )
  .bind('frontend', ({ api }) =>
    web({
      run: { command: ['bun', 'run', 'dev'], cwd: './frontend', port: 3000 },
      env: { API_URL: ref(api, 'url') },
      pages: { users: '/users' },
    }),
  );
```

This describes a managed environment. A child created with `with` binds the same logical names to other infrastructure, such as existing endpoints (see 4.7). `ref(db, 'url')` is a reference descriptor whose value is resolved only when the corresponding resource is available; the parameter of a `bind` callback is a typed handle, so a misspelled name or output does not compile. The process provider must either support configurable ports/isolation or reject unsafe parallel duplication. No implicit shell evaluation of command arrays. `tinfra.bind('api', service(...), { client: http.bind(contract) })` gives the test `api.client`, an HTTP client typed by a manual contract, and `{ client: http.bindGenerated(), source }` one of the contract that generation writes; deriving the contract from the service, database migrations and `web` resources come in later steps (ADR 0012). `defineProject` and `defineTestConfig` remain as sugar over the same object until a separate deprecation decision. Generation also writes `<root>/project.mjs` and `project.d.mts`, which export the same project as `project`, with each generated client typed from its contract module, so tests need no type cast. The view is built from the intact contract modules of the declared bindings; an absent or edited one leaves only its own client untyped, and a view of another configuration is never overwritten. The configuration never imports the view.

### 4.4 Generate and test

```sh
tinfra generate
tinfra generate --check
tinfra test
```

```ts
// users.test.ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('creates a user', async ({ api, db }) => {
  const user = await api.client.createUser({ body: { name: 'John' } });
  expect(user.status).toBe(201);
  expect(await db.client.count('users', { name: 'John' })).toBe(1);
});
```

A resource starts when a test first asks for it, through its callback's destructured first argument, `needs` or `get`; `tinfra test` does not analyze test files. The main process acquires shared resources once and hands their outputs to workers. Each file opens a suite scope and each test opens a test scope. `--only` limits what may be served. A callback whose names cannot be read and that has no `needs` fails with `needs_required`.

`t.test(runner)` takes a `Runner`, the port of a test runner: `test` (with `skip` and `only`), `afterAll` and `outputs`. `vitest` from `tinfra/vitest` is a value that implements it with Vitest's own functions, and the runner's options (`timeout`, `retry`...) are typed per runner and travel with explicit selection. `node:test` is the second implementation (`nodeTest` from `tinfra/node-test`, run with `tinfra test --runner=node:test`) and needed no change in the core. `bun:test` is the third (`bunTest` from `tinfra/bun-test`, run with `tinfra test --runner=bun:test`); like `node:test` it reads the outputs from `TINFRA_OUTPUTS`, and it maps Bun's argument order. `node:test` showed that a runner may run its `before` hook before the file declares its tests, so scopes are opened by the first test that runs, not in a hook.

This illustrates a generated client and bound test fixture facade. `findById` requires a supported generated query model or explicit query definition. Tinfra MUST NOT claim arbitrary ORM-like behavior from migrations alone. The fixture selection must be checked statically where possible and validated at runtime. A manual project can obtain the same fixture types directly from declarations, with no generated folder. Tests may use arbitrary TypeScript logic; unknown dependencies are handled conservatively.

### 4.5 Reuse existing clients and runners

A service MAY expose a client factory receiving the resolved target, credentials and session cancellation context. The caller or provider explicitly defines ownership and release behavior. A borrowed client MUST NOT be closed without permission. A factory with no contract metadata is opaque to automatic test generation and operation-level validation. It can still participate in resource lifecycle management.

The product supports library mode inside ordinary TypeScript test runners (initially prove Vitest integration) and managed mode for declarative or discoverable tests. The managed runner does not have to reimplement assertions, mocking or a complete general-purpose unit runner; reuse a suitable runner through a port where practical. The runtime exposes independent session/fixture APIs. Library mode has fewer scheduling guarantees unless the host runner supplies discovery and dependency information. Native test-writing SDKs in Go/Python/Java are not part of the initial interface; their applications remain valid systems under test.

### 4.6 CLI and project layout

| Command                                                    | Responsibility / phase                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `tinfra init`                                              | Scaffold minimal config; suggest detected sources, never silently modify applications |
| `tinfra validate`                                          | Validate declarations and references                                                  |
| `tinfra generate [--check]`                                | Generate deterministic artifacts or fail on drift without rewriting                   |
| `tinfra introspect <name> [--check]`                       | Start a database resource, read its schema and write its versioned types (ADR 0013)   |
| `tinfra plan`                                              | Explain selected resources, tests, permissions and unknowns without acquisition       |
| `tinfra test`                                              | Execute tests; select project/environment/tags as supported                           |
| `tinfra doctor`                                            | Diagnose dependencies and environment                                                 |
| `tinfra replay`                                            | Later: rerun recorded inputs with explicit environment and mutation authorization     |
| `tinfra graph`, `--affected`, `--watch`, `report`, `clean` | Later: graph, safe selection, development loop, reports, owned-resource cleanup       |

CLI stdout/stderr and structured output contracts must be documented. Proposed exit codes: 0 success, 1 test/assertion failure, 2 configuration/usage/compile error, 3 infrastructure/internal execution failure, 130 user cancellation. Mixed failures need a documented deterministic precedence (cancellation, infrastructure/internal, configuration, assertion). Never report a failed cleanup as success. A zero-test run fails by default unless explicitly allowed.

```text
my-project/
  backend/                    # unchanged
  frontend/                   # unchanged
  tinfra.config.ts
  tinfra/
    definitions/              # optional, as complexity grows
    environments/             # optional
    generated/                # owned by generator, never hand-edited
    tests/
      users.test.ts
  .tinfra/                     # ignored runtime artifacts and state
```

For monorepos, later support an explicit root workspace definition and per-service configs. Stable qualified IDs resolve cross-project references; no implicit recursive scanning of an entire filesystem. Keep source locations and diagnostics relative to the project root when possible.

### 4.7 Defining infrastructure: code, Compose or existing endpoints

The same logical environment can be described in three ways. All three produce the same environment description for the resource engine (ADR 0010), so a test does not know which one was used; a conformance test proves that equivalent definitions give the same services, images, ports and environment. Order and waiting (`depends_on`, `healthcheck`, `command`) are not compared: Docker Compose applies them to its own services.

```ts
// 1. Code only
export default tinfra
  .use(docker())
  .bind('db', postgres({ image: 'postgres:17' }))
  .bind('api', ({ db }) => service({ /* … */ env: { DATABASE_URL: ref(db, 'url') } }));

// 2. Compose: topology from the file, execution by the real `docker compose` (ADR 0013)
export default tinfra.use(compose('./compose.yaml')).bind('api', ({ db }) => service({/* … */}));

// 3. Existing infrastructure: borrowed, never started, reset or deleted by Tinfra
export const staging = t.with({ db: external({ url: process.env.DATABASE_URL }) });
```

Compose declares topology only: it does not carry a database schema or an HTTP contract. Those come from other sources (a discovery source for a service, `tinfra introspect` for a database) and may be hinted with `x-tinfra` extension keys in the same file. `tinfra compose <name> <file>...` analyzes the YAML statically, without starting anything, and writes `.tinfra/<name>/infra.ts` with the service names and their outputs so `compose<Infra>(...)` is typed; `--check` detects it stale. Several files and inline fragments are merged following Compose's documented rules (`!override`, `!reset`) and handed unchanged to `docker compose` at execution; host ports are always random so parallel sessions do not collide. Anything outside the supported Compose subset is an explicit diagnostic.

A name is unique within a scope: binding it twice is an error. `with` creates a child that redefines it explicitly, and dependents follow because references are by binding name. The container platform is a capability registered with `use` (`docker({ via: 'cli' | 'api' })` or `testcontainers()`, ADR 0011), not a parameter of each resource, so changing platform in CI is one line.

### 4.8 Using Tinfra from any test runner

The core does not depend on a test runner. A runner integration opens and closes scopes (`session`, `suite`, `test`, §7.3); that is its whole contract. The same API is available from code:

```ts
import t from './tinfra.config';
import { test } from 'node:test';

test('creates a user', async () => {
  await using env = await t.start(['api', 'db']); // only these and their prerequisites
  const user = await env.api.createUser({ name: 'John' });
  assert.equal((await env.db.users.get(user.id))?.name, 'John');
}); // released in reverse order
```

`tinfra/vitest` is the first integration (`test('…', async ({ api, db }) => …)`); `node:test` is the second and the acceptance criterion: the same test must run on both without a change in the core. A value bound with `bind` lives in the test process; a worker re-imports the configuration and rebuilds its `suite` and `test` handles, and receives only serializable outputs of the `session` scope. To influence a running service, pass configuration through `env` or declare a fake service as a resource: objects inside a service process cannot be substituted.

### 4.9 Developer experience (illustrative, not implemented)

```text
$ tinfra generate
  ✔ api   gin       12 operations   → .tinfra/contracts/api.mjs
$ tinfra introspect db
  ✔ db    postgres  8 tables        → .tinfra/db/schema.d.ts
$ tinfra generate --check               # in CI
  ✘ .tinfra/contracts/api.mjs is stale: POST /users changed. Run tinfra generate.
$ tinfra test
  ▶ session tinfra-7f3a   db ✔ ready 1.8 s   api ✔ ready 0.4 s
   ✓ creates a user (35 ms)
  ■ released api, db
```

Errors name the cause and the consequence: `"api" was not ready in 10 s (GET /health → connection refused); last log lines: …; "db" was ready; both released`, `Dependency cycle: api → worker → api`, `compose.yaml, service "web": network_mode: host is not supported for isolation between sessions`. In the editor `env.` completes the bound names, generated clients and database helpers are typed, and a wrong name or output does not compile.

## 5. Product model and capability ownership

| Concept                       | Meaning                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| ResourceDefinition            | Immutable logical descriptor of an infrastructure resource and its symbolic outputs |
| ServiceDefinition             | Logical service identity, optional operations, connections and bindings             |
| EnvironmentBinding            | Concrete target, provider configuration, credentials reference and ownership        |
| ContractSource                | Manual, external specification, explicit introspection or adapter source            |
| Contract / OperationContract  | Interface and protocol semantics, inputs, outputs, errors, transport mapping        |
| SemanticType                  | Domain identity distinct from underlying representation                             |
| ClientFactory / ClientBinding | Typed session-bound access to operations or an existing client                      |
| BehaviorContract              | Explicit testable guarantees, relationships and constraints                         |
| TestDefinition                | Executable test and known resource/operation dependencies                           |
| ExecutionPlan                 | Validated selection, provisioning order, isolation, budgets and policy              |
| Session                       | Scoped execution and resource ownership boundary                                    |
| Evidence / TestResult         | Redacted observations, assertions and lifecycle outcomes                            |

Logical resource IDs and physical instances MUST remain distinct. A logical service can have multiple instances in isolated sessions. Contract identity MUST be stable independent of base URL, port, process ID or worker. Resource ownership and contract source ownership are separate. Do not place a service's implementation details into the global model if a protocol-specific extension can represent them.

## 6. Declaration, contract compilation and linking

### 6.1 Phase separation

```text
Trusted TS configuration evaluation
  -> descriptor validation and reference resolution
  -> static contract import / normalization / linking
  -> optional explicit discovery (separate operation)
  -> deterministic contract artifacts / client generation (optional)
  -> test discovery and execution planning
  -> resource acquisition and readiness
  -> tests, evidence, cleanup and results
```

Declarative factories MUST NOT perform I/O or start resources. Evaluation of user TypeScript is trusted code execution, not a sandbox; arbitrary user imports can perform side effects. Document this and do not claim that a library can prove arbitrary config purity. `plan` and static generation MUST NOT start managed infrastructure or mutate external services. Remote imports and live schema introspection are explicit I/O modes with timeouts, permission checks, provenance and separate caching. Validate reference paths, duplicate IDs, missing dependencies, capabilities and incompatible bindings before acquisition where possible.

Compiler orchestration composes typed source importers and generators without depending on concrete source formats or execution adapters. JSON Schema processing consumes a schema graph, while artifact ownership and drift checks consume a generated plan. These are independent dimensions: multiple source formats may produce the same protocol contract, and schema systems may be reused across protocols. See ADR 0005 for the approved direction and current migration limitations.

### 6.2 Contract intermediate representation (IR)

Create a versioned, serializable representation for normalized portable contracts. Keep local callbacks, schema objects and client factories in a separate in-memory extension registry, referenced by stable identifiers where needed. A local definition is not necessarily portable; reject unsupported compilation/distribution explicitly. Do not silently drop refinements or transformations.

The IR SHOULD carry: schema version; stable qualified contract and operation IDs; original source/dialect and source locations; source digest; protocol and interaction kind; input/output/error schemas; wire encoding, presence and nullability; semantic identities; operation-specific metadata; references and relationships with provenance; required capabilities; explicit unsupported/opaque markers. Protocol extensions are namespaced and validated by their owner. Avoid one universal request/response interface that cannot describe events or streaming.

Use a discriminated model for unary request/response, publish/subscribe, streaming and other interaction kinds; implement only supported kinds initially. Resolve references without expanding recursive schemas indefinitely. Preserve source distinctions such as OpenAPI response status, headers, parameter serialization, Protobuf field numbers, presence and oneof. Unsupported source features MUST produce actionable diagnostics; never silently approximate a contract in a way that accepts invalid traffic.

### 6.3 Sources and authority

| Source                      | Derivable                                          | Limitations                                                                                     |
| --------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Manual TypeScript           | Operations, types, declared constraints            | Arbitrary callbacks may not be serializable                                                     |
| OpenAPI                     | HTTP methods, paths, parameters, schemas, statuses | Does not prove business correctness, topology or safe mutations                                 |
| Protobuf descriptors        | gRPC methods, message types, interaction kinds     | Behavioral rules need annotations or explicit declarations                                      |
| gRPC reflection             | Live descriptors if enabled                        | Explicit network access; never required for static generation                                   |
| SQL DDL / migrations        | Supported schema, columns, constraints             | Arbitrary SQL and ORM queries require explicit support; introspection can require disposable DB |
| Web route/page definitions  | Declared routes and interaction models             | URL alone does not describe browser behavior                                                    |
| AsyncAPI / GraphQL / Arazzo | Protocol descriptions, schemas or workflows        | Later adapters with dialect support matrices                                                    |
| Existing client             | Declared subset of operations or opaque factory    | No automatic validation of hidden behavior                                                      |

Initial importer: OpenAPI 3.1 subset with a published support matrix; add 3.0 with explicit normalization and fixtures rather than silently mixing dialect semantics. Resolve local refs first. Remote refs opt-in with limits and allowlists. Follow with Protobuf descriptor import and gRPC unary execution; streaming has a separate milestone. Type-only TypeScript annotations cannot be reflected at runtime without a compiler/generator or runtime schemas.

CLI source adapters are registered in `tinfra.config.ts`; each adapter validates its options, discovers a portable contract and supplies a safe cache fingerprint or disables caching.

Authority is explicit: base authoritative contract + reviewed enrichments. Conflicting definitions fail unless an explicit named override is permitted; report original and replacement provenance. Observations and heuristics are suggestions, never automatically accepted expectations. Preserve upstream inputs; do not rewrite OpenAPI/Protobuf files in normal generation.

### 6.4 Generation and drift

Generation is a compiler capability, not a prerequisite for manual clients. It MUST be deterministic for identical canonical inputs, source digests, pinned generator/plugin versions and options. Sort maps only where ordering is semantically irrelevant; preserve ordered fields when necessary. Avoid absolute machine paths, random names, wall-clock timestamps and credentials in generated source. Define stable identifier collision handling; do not silently rename public operations on regeneration.

Output includes typed client bindings, optionally contract/schema artifacts, and a versioned manifest mapping source hashes, generator versions, options, generated files and digests. Write atomically where practical; never overwrite handwritten files or delete paths not owned by the manifest. Guard against symlink/path traversal. `generate --check` detects missing, changed and stale generated files without modifying tracked contents. Initial default: commit deterministic generated client files and manifest for IDE availability and drift review; ignore runtime artifacts and allow opt-in uncommitted generation with a documented clean-checkout build step. Record the decision in an ADR before implementation.

The generated client MUST support a convenient successful-result path and a documented raw/negative path preserving transport status, headers/trailers, body and validation failures. Type generation and runtime validation are separate guarantees. Do not silently retry non-idempotent operations or hide error responses behind uninformative exceptions.

## 7. Infrastructure graph and execution runtime

### 7.1 Graph semantics

Maintain distinct graphs for distinct questions:

| Graph        | Nodes and edges                                                | Invariants                                                                  |
| ------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Provisioning | Resources and required readiness/outputs                       | Acyclic for the supported initial scheduler; reject cycles with a full path |
| Interaction  | Services, operations and communication relationships           | Cycles allowed; do not infer startup ordering from communication alone      |
| Dataflow     | Output, input, identity and transformation references          | Typed endpoints and explicit relationship semantics                         |
| Test impact  | Tests, operations, resources, contracts and known dependencies | Conservative transitive closure; unknown edges invalidate unsafe exclusion  |
| Repository   | Workspaces and source modules                                  | Acyclic, deny-by-default; independent from user infrastructure graphs       |

A symbolic reference contains the logical resource ID, output path and expected type/capability. Runtime resolves it for the current session; do not stringify or evaluate it prematurely. References used in configuration MUST be discoverable without parsing arbitrary user expressions. Provide approved composition helpers for derived values. Arbitrary computed dependencies require explicit declarations. Edges record origin: declared, observed or inferred. Observed/inferred edges have evidence and scope, and are not proof that an unobserved dependency is absent.

### 7.2 Resource providers and ownership

A provider defines the supported configuration, capabilities, acquisition, readiness, outputs, failure diagnostics and release strategy. Use small composable ports; avoid a universal interface requiring every adapter to implement every lifecycle or testing feature. Acquisition should register cleanup immediately after obtaining ownership, even if a later readiness step fails.

Resources are either **owned** (created by Tinfra for a session, subject to cleanup) or **borrowed** (existing infrastructure, not owned by Tinfra). Borrowed resources MAY be used with explicit permissions but MUST NOT be stopped, deleted, reset or migrated by default. An ownership label or lease MUST identify resources created by Tinfra; cleanup must check ownership, not rely on resource names alone.

Lifecycle states: declared → acquiring → ready → releasing → released; acquisition/readiness/execution/release failures are explicit states or outcomes. Acquisition and release operations must be safe under cancellation; release must be idempotent where the provider allows it. A failed acquisition cleans up partial resources. Release errors are reported separately and never mask the original test failure. Enforce bounded readiness and cleanup deadlines; record any unreleased owned resources for recovery. In-process finalizers cannot guarantee cleanup after SIGKILL or host failure; implement lease/ownership-based recovery for supported providers before advertising crash recovery.

### 7.3 Sessions, scopes and isolation

A session owns a resolved environment and execution context. Scope names: `test`, `scenario`, `suite`, `worker`, `session`; `external` denotes borrowed ownership rather than a managed scope. Default to the smallest safe scope for mutable test data. Sharing a process or container is distinct from sharing database state. Wider scopes require explicit isolation strategies (schema/database per test, tenant IDs, namespaces, snapshots, transactions or verified resets). A test must not access another session's secrets, client handles or isolated data.

Acquire only resources required by known test dependencies and their transitive prerequisites. In arbitrary library-mode tests, acquire the explicitly requested resources or conservatively provision the declared set. Maintain deterministic scheduling order for equivalent inputs where practical. Release dependents before their dependencies; handle parallel acquisition failures and wait for cleanup to settle. Provide cancellation and deadlines across provider calls, test calls and worker shutdown. Do not treat cancellation as a successful test or silently swallow defects.

With workers, the main process acquires the `session` scope and passes only serializable outputs to workers; `suite` and `test` scopes are created inside the worker from the re-imported configuration, so factories never cross a process boundary. Values that change per test are factories evaluated once per scope instance. Release uses its own deadline signal, because the session signal is already aborted after a failure or cancellation (ADR 0010).

### 7.4 Environments and execution plans

Environment bindings choose existing endpoints, local processes, Docker containers/Compose, mocks or later Kubernetes/remote execution. The logical contract is unchanged unless the environment explicitly declares a different compatible contract version. A test declares required capabilities; planning rejects unavailable capabilities instead of silently substituting weaker assertions.

An execution plan includes selected tests, known dependencies, ownership, isolation, readiness, concurrency limits, target policy, and reasons for any conservative fallback. It must not contain resolved secrets. Support global and per-resource concurrency budgets; use exclusive locks for resources that cannot be safely shared, with deadlock-safe acquisition ordering. No unbounded parallel requests or implicit retries of state-changing calls. Retry infrastructure readiness and explicitly retry-safe operations only; retain attempt history.

Start with in-process/local execution. Keep execution and reporting interfaces independent from the local scheduler so remote workers can be added later. Remote execution requires an explicit serializable plan, artifact distribution, version negotiation, authenticated transport, secret delivery, cancellation, leases and recovery. Arbitrary local closures are not portable by default. Do not build these distributed mechanisms before a demonstrated need.

The container platform is a registered capability (`docker({ via })`), and Docker Compose is an importer (`tinfra/project`) that analyzes the file statically and runs the real `docker compose` under a per-session project name, with an ownership label and `down -v` on release. Static generation and compilation never acquire infrastructure: reading a database schema is the explicit `tinfra introspect` command. See ADR 0011 and ADR 0013.

## 8. Testing, evidence and adaptive verification

### 8.1 Test model and failure classification

Tests may be user-authored, generated or imported through supported workflow adapters. A test definition declares a stable ID, display name, requirements, optional tags, timeout and body or portable scenario. Generated cases record source operation, strategy and seed. Scenario steps have stable IDs and typed output references. Results distinguish passed, assertion failed, invalid configuration, infrastructure failed, timed out, cancelled and explicitly skipped. Skips must carry a reason. Reports include cleanup outcomes independently of the test result.

Support deterministic input generation with bounded examples and reproducible seeds. Begin with documented conformance checks, then integrate property-based generation (evaluate fast-check). Negative testing must use an intentional raw/unsafe-test-input API; a strongly typed success client must not prevent deliberate malformed requests. This API is not an excuse for unsafe type assertions in Tinfra internals.

### 8.2 Behavioral contracts

A behavior contract is a user-authored assertion about observable system state, not a second interface schema. It defines a trigger, variable bindings, expected observations, correlation, timing constraints and required capabilities. Example: creating a user through HTTP must make that specific user retrievable through gRPC and publish a correlated event. The expected user ID comes from the operation response, not a guessed ID.

Illustrative API:

```ts
defineBehavior({
  id: 'users.user-created',
  trigger: api.createUser,
  guarantees: [
    relation.equals(api.createUser.output.id, users.getUser.input.id),
    // An event observation would also bind its correlation key and deadline.
  ],
});
```

This describes a data relationship, not an automatically executable proof that the second operation happened. Executable guarantees must specify how to observe/trigger the operation. Support equality, identity/reference, ownership, correlation, transformation, temporal ordering and invariants progressively. Async checks need an explicit deadline, subscription setup before the triggering action where events may be lost, correlation predicates and bounded polling/backoff where appropriate. Observational errors and assertion failures must remain distinguishable.

### 8.3 Evidence and replay

Capture only what configured clients, providers or instrumentation can observe. Provide typed event envelopes with run/session/test/step IDs, timestamps or sequence, category, outcome and redacted payload metadata. HTTP request/response, gRPC status, SQL checks, browser observations, resource events and OpenTelemetry spans may be correlated. An external service's internal database calls are not automatically visible. Label evidence as direct observation, user assertion or inferred association. Never display inferred causal ordering as verified fact.

A failure artifact should include test/operation IDs, contract/source digests, code and environment version references, seed, permitted inputs, bounded diagnostics, assertion differences, and cleanup summary. Sensitive data is redacted before persistence or export; prefer allowlisted evidence and size limits. Use bounded buffers/streaming with explicit dropped-event counters. A report failure must not turn a failed test into success. Replay reconstructs supported inputs and setup, not necessarily external state; it must reapply current permissions and never replay mutations against production by accident.

### 8.4 Adaptation and impact-based selection

Start with explicit dependencies. Later infer candidate relationships from compatible schemas, declared mappings, correlated traffic and traces; record the source and uncertainty, allow review, and do not rewrite expected outcomes from observed behavior. Missing or stale dependency information triggers wider execution or full suites. Selection is an optimization, not a completeness proof; periodically compare affected runs with full suites and report reasons for selection and exclusion. Cache deterministic compilation artifacts keyed by inputs and tool versions, not successful test outcomes against mutable external systems by default.

## 9. Extensibility and adapters

Define extension ports close to their ownership and use an explicit capability registry at composition time. An adapter may implement any supported combination of resource provider, protocol transport, client binding, contract importer, code generator, assertion/observation provider, test generator or reporter. It must declare capability versions and configuration schema, requirements and supported feature subset. A provider with missing functionality must return an explicit unsupported-capability diagnostic; never supply a no-op implementation that appears successful.

Native extensions are TypeScript modules; advanced extension authors MAY use documented Effect interfaces. The default consumer API does not require Effect. Built-in and third-party adapters should use the same ports and conformance suite. Separate optional importers from raw transport entry points and dependencies. For example, HTTP raw/manual clients must not load the OpenAPI importer; use an optional `@tinfra/http/openapi` entry only if its parser dependency is safely optional, otherwise create a separate importer package. A subpath alone does not make an npm dependency optional.

Plugin registration is explicit and scoped, not an import-time global side effect. Detect duplicate IDs, incompatible versions and unsupported capabilities before execution. Native plugins run trusted code with the host's privileges. External process plugins, if later introduced, require a versioned protocol, bounded communication, permission and process isolation policy; a subprocess alone is not a security sandbox. The `tinfra` object is the composition point: `use` registers capabilities and importers, and `bind` declares named resources and values. Names and capabilities are unique per scope (a duplicate is a composition error, a child scope redefines explicitly), instances are immutable, dependencies are explicit (`ref` calls for resources, `needs` for values) and are never inferred from function source, and values that change per test are factories (ADR 0012). No automatic download/execution of unknown plugins in initial scope. Adding a normal adapter for an existing capability should require no modification of core; a genuinely new capability may require a reviewed extension-contract change.

## 10. Type and contract system

### 10.1 Type ownership and single source of truth

Every type belongs to the feature that owns its meaning. Keep small private types beside their use; place reused feature models in `model.ts`. Do not create package-wide `types/`, `schemas/` or `interfaces/` dumping grounds. Use plain TypeScript for trusted internal computation and Effect Schema at trust boundaries (external inputs, config, persisted artifacts and wire representations). Derive types from schemas when the schema is authoritative; never maintain an equivalent interface and schema manually. Imported external schemas remain authoritative; normalized artifacts and clients are derived outputs.

```ts
import { Schema } from 'effect';

export const Resource = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});
export type Resource = typeof Resource.Type;
```

The schema API shown must be verified against pinned Effect 4. A schema and its type may share a PascalCase identifier intentionally. Where encoded and decoded representations differ, derive separately named types (`ResourceEncoded`, `ResourceDecoded`) from the schema's supported type utilities. Do not assume every schema can be serialized or code-generated.

### 10.2 Type construction conventions

| Construct           | Use                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `interface`         | Named structural object/port where appropriate; no intentional declaration merging unless a documented extension point |
| `type`              | Closed shapes, unions, discriminated unions, aliases, derived/mapped/conditional types                                 |
| Schema              | Authoritative runtime-validated input/output, codec, persisted or external data                                        |
| Branded type/schema | Semantic IDs and domain identities that should not be interchangeable                                                  |
| Class               | Effect service identity, tagged errors or justified encapsulated state/behavior                                        |
| `unknown`           | Untrusted input, opaque data, catch values; narrow or decode before use                                                |
| `never`             | Impossible states, exhaustive checks; not an escape hatch                                                              |

Use discriminated unions for alternatives, exhaustively handle variants, avoid boolean combinations representing impossible states. Prefer `readonly` fields, `ReadonlyArray`, `ReadonlyMap` and `ReadonlySet` at boundaries. Local mutation is allowed for clear algorithms/performance without leaking shared mutable state. `readonly` is static, not a runtime deep freeze. Use no implicit global state, generic service locator or mutable registry.

Public APIs must expose stable, intentional signatures. Explicit return types for ordinary exported functions and service ports are the default; approved inference-heavy factories may derive their signature when declaration output is stable and tested. Keep internal variables and small pure helpers inferred when clear. Avoid leaking inaccessible implementation types into public declarations. Evaluate `isolatedDeclarations` per published package; do not enable it globally until inference compatibility is proven.

### 10.3 Inference-first design

Use type inference from descriptors and schemas, literal-preserving generics, `const` type parameters and `satisfies` where useful. Generic type parameters should be descriptive (`TContract`, `TInput`, `TOutput`, `TServices`); `T`, `A`, `B` are acceptable for small generic algorithms; `A`, `E`, `R` follow Effect semantics when applicable. Avoid overloads or recursive type machinery unless justified by measurable DX. Preserve optionality, nullability and literal unions. Type tests must verify that invalid inputs fail and correct inputs retain precise types. Do not widen to `any` to make inference compile.

```ts
export function define<const TContract extends HttpContract>(contract: TContract): TContract {
  return contract;
}
```

Standard Schema is the proposed public interoperability boundary for user-provided validators. It can provide validation and inference without forcing users onto Effect Schema or Zod; it does not guarantee codec support, AST introspection, serialization or generation. Treat each of those as a separate capability and reject unsupported conversion explicitly.

### 10.4 Semantic identities and cross-language representations

A semantic type carries a qualified identity (e.g. `kena.UserId`) and a structural representation, not merely a field name. UserId and GuildId may both be strings but MUST be incompatible when declared distinct. Preserve identity in normalized contracts and generated TypeScript clients; wire values remain ordinary strings/numbers unless a protocol explicitly encodes identity. Define explicit conversion/validation when an external value enters a branded type. Branding alone is compile-time information and does not prove that a string belongs to an actual user.

```ts
const UserId = Schema.String.pipe(Schema.brand('kena.UserId'));
const GuildId = Schema.String.pipe(Schema.brand('kena.GuildId'));
type UserId = typeof UserId.Type;
type GuildId = typeof GuildId.Type;
```

Support explicit semantic annotations in manual declarations, source metadata or enrichments. A proposed OpenAPI extension is `x-tinfra-semantic-type`; it is not a standard. For Protobuf, evaluate custom options or explicit external mappings and existing validation metadata. Do not infer identity equivalence solely from matching names or schemas. Qualified IDs prevent collisions across projects/adapters; aliases require explicit compatibility mappings.

Each relevant contract distinguishes structural type, semantic identity, wire representation, runtime representation, constraints, codec, relationships and provenance. A codec declares encode/decode behavior, supported ranges, precision, nullability and error handling. Conversion must be lossless for its declared domain or explicitly lossy with policy and diagnostics. Validate round-trip laws for reversible codecs and canonicalization laws for non-identical encodings.

| Source / issue                    | Required policy                                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Go `int64` / `uint64`, SQL BIGINT | Preserve exact values using bigint/string or a lossless parser; reject unsupported unsafe conversions |
| Protobuf 64-bit integers          | Respect binary and ProtoJSON representations; do not conflate them                                    |
| Decimal / SQL NUMERIC             | Use an explicit decimal/string representation; do not silently round to Number                        |
| Bytes                             | Preserve binary semantics and declared base64/other wire encoding                                     |
| Timestamp                         | Declare precision and timezone semantics; reject/record loss of sub-millisecond precision             |
| `oneof`, unions, enums            | Preserve discriminators, presence and supported unknown-value policy                                  |
| Null vs absent                    | Keep them distinct when the protocol distinguishes them                                               |
| IDs with matching wire formats    | Use nominal types and runtime relationships; same format is not semantic equality                     |

A Go API sending a large integer as a JSON number can lose precision in the default JavaScript parser before validation. Validate raw transport parsing when exactness is required; converting an already rounded Number to bigint cannot recover the original. Add boundary fixtures for 2^53 ± 1, signed/unsigned extrema, decimal precision, bytes, optional/null fields and timestamp boundaries. Tests should include real cross-language producers/consumers, not only TypeScript mocks.

### 10.5 Dataflow validation

Compile-time branded clients catch incorrect use in Tinfra-authored code. They do not prove that a frontend or another service using its own transport sends the right ID. Runtime verification must observe the actual request and compare the bound value against an explicit expectation (e.g. the browser's `/users/:id` request contains the created user ID, not a guild ID). Use distinct seeded values to make swapped-identity tests meaningful. A valid schema or HTTP 200 is insufficient evidence of the correct relationship. Instrumentation, browser request interception, test proxies or explicit checks are opt-in evidence sources.

## 11. Security and operational requirements

- Treat configuration, plugins and tests as executable trusted code. Do not claim sandboxing of arbitrary TypeScript. Never execute untrusted repository code with privileged CI credentials.
- External targets default to restricted test policies. Automated mutation, fuzzing, resource resets, load and fault injection need explicit target authorization and bounded budgets. HTTP GET is not proof of read-only behavior. Explicit user-authored actions follow the documented target policy; arbitrary host code is outside the library's control. The policy: Tinfra never changes a borrowed resource on its own, migrations included. What a test calls is the author's decision, `atOnce` and `survives` included: they receive functions and cannot tell what these reach, so the documentation warns instead. Cases that Tinfra generates by itself (Phase 4) need explicit permission for a borrowed target.
- Use environment variables or secret references; resolve only at execution, redact errors, do not persist secrets in contracts, manifests, traces or snapshots. Avoid dumping arbitrary request bodies and headers by default; redact authorization, cookies, tokens, credentials and configured sensitive fields.
- Remote contract references and discovery need allowlisted network access, protocol and size/depth limits, timeouts, safe parsers and path traversal protections. Never fetch arbitrary references as an implicit import side effect.
- Limit child process privileges, filesystem access where feasible and resource budgets; do not interpolate untrusted strings into shell commands. Docker access is privileged. Document risks and required permissions. Do not make privileged containers the default.
- Verify TLS by default. Any test-only insecure override is explicit and scoped. Prevent accidental execution against production via environment and target policy; do not rely solely on host-name heuristics.
- Use dependency and secret scanning, minimal CI permissions, protected publishing and immutable reviewed third-party CI action pins where feasible. Disclose known limitations of scanning and the trust boundary.

## 12. Repository architecture

### 12.1 Architectural style

Use a modular Bun workspace monorepo, vertical feature slices inside each package, ports and adapters across boundaries, and a functional core with Effect-based effectful orchestration. Do not impose Clean Architecture directory hierarchies on every small feature. A package exists for a real boundary (distribution, dependency isolation, independently meaningful public API or release ownership). A module is a cohesive feature boundary inside a package; a file implements part of that feature.

Every workspace package and internal tool follows an explicit registered profile: foundation, contracts, engine, adapter, integration, facade, cli, or tooling. Each requires `package.json`, `tsconfig.json`, `README.md`, and `src/index.ts`; tests, type tests, and approved API reports are required when applicable. The package source root contains only that explicit re-export barrel and registered functional module directories. A re-export-only facade does not need an artificial module. Each first-level module exposes its authorized API through `index.ts` and owns its types, errors, schemas, and implementation. Within-module imports target implementation files; cross-module imports target authorized entries and require registered default-deny dependency edges. Cycles, private cross-module imports, own-barrel imports, generic dumping grounds and artificial numbered partitions are prohibited.

Use `model.ts`, `schema.ts`, `service.ts`, `layer.ts`, `errors.ts`, `codec.ts`, `constants.ts`, `define.ts`, `create.ts`, and `config.ts` only when their owning module needs that responsibility. Descriptive filenames are permitted. Test and type-test trees mirror the owning module structure where applicable. A new module or package requires a reviewed registry and policy change; scaffolding proposes boundaries but does not approve them.

### 12.2 Target repository layout

```text
tinfra/
  packages/
    contracts/                # portable contracts, validation and source shapes
    tinfra/
      src/
        runtime/             # graph, lifecycle, provider ports and runners
        clients/             # HTTP, unary gRPC and browser clients
        infrastructure/     # engines, resources and database drivers
        sources/             # static discovery and protocol importers
        artifacts/           # generation, ownership and artifact plans
        project/             # configuration, preparation and orchestration
      analyzer/              # native Go source analyzer
    cli/                     # executable and terminal interaction
    kit/                     # structured workflows for scripts and agents
  tooling/
    architecture/             # policy checker and its own tests
    policies/                 # canonical registry, rules, exception schema
    scaffold/                 # approved templates
    release/                  # distribution verification
  tests/
    generation/              # generation and adapter capability scenarios
    projects/                # project lifecycle and cross-package workflows
    http/                    # cross-language HTTP consumers and servers
    distribution/            # installed consumers and dependency compatibility
  benchmarks/
  examples/
  website/                   # independent landing and documentation site
  docs/
    specification/
      TINFRA-SPECIFICATION.md
    engineering/              # focused guides derived from this specification
    decisions/                # numbered ADRs
  .github/
    workflows/
    CODEOWNERS
  .changeset/
  AGENTS.md
  README.md
  package.json
  bun.lock
  bunfig.toml
  tsconfig.base.json
  tsconfig.json
  .oxlintrc.json
  .oxfmtrc.json
```

This is the target organization, not an instruction to create empty placeholders. Initially implement core, contracts, HTTP and the minimal facade, then add compiler/runtime/CLI as needed. Grouping directories are not packages and do not get fake manifests. Root scripts own repository tooling; each workspace declares its direct production and development dependencies. Use a single lockfile, workspace protocol for internal references, catalogs for aligned shared versions, and isolated dependency installation. Explicit workspace paths or validated patterns must exclude grouping directories. Use `bun install --frozen-lockfile` in CI. Pin Bun and all critical tools; test upgrades through dedicated PRs.

The React Router SSR example's external npm lock is an approved exception solely for reproducible isolated installation of that example's external dependencies; the workspace retains its single lockfile.

### 12.3 Production dependency matrix

An allowed edge does not mean that it is required. All undeclared edges are forbidden. External dependencies are separately reviewed.

| From                 | Allowed direct workspace dependencies |
| -------------------- | ------------------------------------- |
| `tinfra`             | None                                  |
| `@tinfra/cli`        | `tinfra`                              |
| `@tinfra/kit`        | `tinfra`                              |
| `@tinfra/workspaces` | `tinfra`                              |

The registry enforces module edges inside Tinfra as well. Project orchestration coordinates the lower capabilities; runtime does not import concrete engines, parsers or generators. Sources and artifacts remain independent: sources read evidence and produce contracts, while artifacts use contracts or plans without executing services. Infrastructure engines implement ports; resources and database drivers are not engine-specific. The four workspaces produce four JavaScript tarballs and two platform-filtered Go analyzer tarballs.

Check manifest dependencies and actual resolved source imports, including type-only edges, re-exports, literal dynamic imports, package aliases and TS resolution. Keep development/test edges separate; production cannot import tests, tooling or examples. Ban cross-workspace relative paths, private subpath imports, source aliases that bypass package exports and unapproved nonliteral dynamic imports. Native module loading in an explicitly designed plugin loader is a reviewed exception, not a general loophole. Cycles are forbidden including type-only edges unless a future ADR changes that rule.

## 13. Workspace and module templates

### 13.1 Package template

```text
packages/adapters/http/
  package.json
  tsconfig.json
  README.md
  src/
    index.ts
    definition/
      index.ts
      model.ts
      schema.ts
      define.ts
    client/
      index.ts
      create.ts
      request.ts
      response.ts
    transport/
      index.ts
      service.ts
      layer.ts
      errors.ts
  test/
    definition/
    client/
  typetest/
    inference.test-d.ts
```

An optional importer uses its own module and public entry point only when needed. A package README states purpose, permitted dependencies, public entry points, initialization behavior, capabilities and test commands. A local `AGENTS.md` is optional and contains only package-specific instructions. Tests mirror feature organization; cross-package tests live under root `tests/`. Public API reports live under `etc/` when required. Administrative package roots use a template allowlist. Do not create empty files or directories for absent concerns.

All production TypeScript, including internal tooling and scripts, belongs under authorized `src/` directories. Unit tests belong under dedicated `test/` directories, type tests under `typetest/`, and cross-package tests under their designated root `tests/` categories. Test utilities and fixtures remain outside production sources. Test directories mirror their source features. Production never imports test code; test files must not be renamed to evade this policy.

### 13.2 Module boundaries

Each feature module is registered or deterministically identified by the architecture policy. If it is consumed by another module, its `index.ts` is its authorized feature entry. Private leaf subdirectories need no barrel. Module implementation files are private outside the feature even if exported from a file for local use. An exposed nested feature must have an explicit owner and entry point. The registry defines the allowed module-to-module dependency graph; default deny. Scaffolding and approved policy changes are required when adding new module boundaries. Avoid ambiguous nested ownership: a file belongs to its nearest registered feature, or the package root module if none. The package root composition files may depend on authorized module entries but may not bypass them.

### 13.3 File roles

| File                      | Meaning                                                  |
| ------------------------- | -------------------------------------------------------- |
| `index.ts`                | Re-exports only; authorized module/package/subpath entry |
| `model.ts`                | Owned structural models and static types                 |
| `schema.ts`               | Runtime schemas and derived types                        |
| `codec.ts`                | Explicit encoders and decoders                           |
| `service.ts`              | Effect service identity and contract                     |
| `layer.ts`                | Live service construction and dependencies               |
| `errors.ts`               | Feature-owned typed errors                               |
| `define.ts`               | Declarative constructor/factory for descriptors          |
| `create.ts`               | Instance/client factory                                  |
| `validate.ts`             | Feature-specific validation                              |
| `constants.ts`            | Cohesive feature-owned constants                         |
| `resolve-dependencies.ts` | Example of a specific functional implementation name     |

Do not create a role file unless it has a responsibility. Split by domain/function, not by arbitrary sequence. For example, `serialization/` and `readiness/` are meaningful; `utils/`, `helpers/`, `misc/`, `common/`, `shared-utils/`, `part-1/` and generic `manager/` are forbidden in source unless a reviewed exception establishes a specific meaning. `internal/` is permitted only for cohesive private implementation with a documented owner, not a catch-all. A feature should not use subfolders merely to move beyond file count limits.

## 14. Naming conventions (normative)

All handwritten source names, documentation, public identifiers, diagnostic messages and commit/PR descriptions use English. The canonical product name is **Tinfra** in prose and `tinfra` for the CLI and main package. Use the spelling consistently; avoid alternative names from transcription.

| Entity                                  | Convention                                                                               | Examples                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Workspace / npm package                 | lowercase kebab-case; `@tinfra/` scope except main facade                                | `@tinfra/core`, `@tinfra/grpc`                         |
| Feature directory and source file       | lowercase kebab-case; role filenames from §13                                            | `data-flow/`, `resolve-reference.ts`                   |
| Public module namespace                 | PascalCase when explicitly exposed                                                       | `Http`, `Resource`                                     |
| Adapter factory/object                  | camelCase, domain-specific                                                               | `http`, `grpc`, `postgres`, `createClient`             |
| Functions/methods                       | camelCase, verb + object                                                                 | `defineProject`, `resolveReference`, `acquireResource` |
| Variables/parameters/fields             | camelCase, descriptive noun                                                              | `resourceId`, `baseUrl`, `wireValue`                   |
| Predicate                               | `is`, `has`, `can`, `supports`, `should` prefix                                          | `isOwned`, `supportsStreaming`                         |
| Types/interfaces/classes/schemas        | PascalCase, domain noun                                                                  | `ResourceDefinition`, `UserId`, `OperationInput`       |
| Generic parameter                       | `T` + descriptive PascalCase or conventional single letter in local algorithms           | `TContract`, `TServices`, `A`, `E`, `R`                |
| Branded identity                        | PascalCase type, qualified stable semantic key                                           | `UserId`, `kena.UserId`                                |
| Effect service                          | PascalCase with `Service` suffix                                                         | `SessionService`                                       |
| Effect layer                            | PascalCase feature name + `Live` or `Test`; named alternatives allowed                   | `SessionLive`, `SessionTest`, `SessionInMemory`        |
| Effect service key                      | `@tinfra/<package>/<ServiceName>`                                                        | `@tinfra/runtime/SessionService`                       |
| Error type/class                        | PascalCase + `Error`                                                                     | `ContractImportError`, `ReadinessTimeoutError`         |
| Error discriminator                     | Stable PascalCase literal matching error class                                           | `ContractImportError`                                  |
| Error/policy diagnostic code            | Stable uppercase category + numeric identifier                                           | `CONTRACT-001`, `MODULE-002`                           |
| Literal union values and capability IDs | lowercase kebab-case; dot-delimited qualified capability names                           | `request-response`, `database.query`                   |
| Constants                               | camelCase for ordinary values; UPPER_SNAKE_CASE for true fixed protocol/budget constants | `defaultOptions`, `MAX_SCHEMA_DEPTH`                   |
| Environment variables                   | UPPER_SNAKE_CASE, Tinfra-owned prefixed                                                  | `TINFRA_LOG_LEVEL`, `DATABASE_URL` (external)          |
| CLI commands and flags                  | lowercase kebab-case                                                                     | `generate --check`, `test --affected`                  |
| Root script names                       | lowercase, colon-separated namespaces                                                    | `test:types`, `check:architecture`                     |
| Test filenames                          | feature/action + `.test.ts`; types `.test-d.ts`; benchmarks `.bench.ts`                  | `resolve-reference.test.ts`, `inference.test-d.ts`     |
| Test descriptions                       | Clear behavior phrase; identify failure condition                                        | `rejects references to unknown resources`              |
| ADR                                     | four-digit sequence + kebab-case title                                                   | `0001-bun-workspaces.md`                               |
| Generated symbol                        | Stable operation/type names with deterministic disambiguation                            | `getUser`, `GetUserInput`                              |
| Generated paths                         | lowercase kebab-case with explicit generated ownership                                   | `generated/users-client.ts`                            |

### 14.1 Specific naming rules

Use `Id`, `Url`, `Http`, `Grpc`, `Api`, `Sql`, `Json` as words in compound TypeScript identifiers: `userId`, `apiUrl`, `HttpClient`, `GrpcService`, not `userID`, `APIURL` or `HTTPCLIENT`. Standalone imported third-party names and protocol identifiers retain upstream spelling (`URL`, `JSON`, Go `UserID`, Protobuf field names). Adapter packages remain `http`, `grpc`, etc. No `I` prefix for interfaces, no `T` prefix for ordinary non-generic types, no `_` prefix as a privacy convention, no `Impl`/`Manager`/`Util` suffix when a domain-specific name is available. Use `create`, `define`, `parse`, `decode`, `encode`, `validate`, `resolve`, `acquire`, `release` according to actual behavior: `define` is declarative; `parse` reads a representation; `decode` validates/converts; `validate` checks; `create` constructs; `acquire` may perform I/O. Do not call an effectful operation `get` if that obscures a costly acquisition.

Resource and service logical IDs use stable lowercase kebab-case segments, with a documented dot-qualified namespace when needed (`payments.api`, `users-db`). Definition object keys may be idiomatic camelCase for client ergonomics. External operation IDs, routes, SQL identifiers, Proto names and JSON wire field names are preserved; generated local names may be normalized but must maintain a reversible mapping and report collisions. Never rename a source field silently for style. Public naming stability is governed by compatibility policy.

Boolean names should describe positive states; avoid double negatives. Use units in variable names when ambiguous (`timeoutMs`, `maxBytes`), or a typed duration. Do not create broad `Data`, `Info`, `Result`, `Options` types without a domain qualifier. Distinguish `Input`, `Output`, `Encoded`, `Decoded`, `Options`, `Config`, `Definition`, `Provider`, `Client`, `Context` and `State` by role. Document opaque IDs and lifetime semantics.

## 15. Imports, modules and barrel exports

### 15.1 Import policy

| Relationship                    | Required import                                                         |
| ------------------------------- | ----------------------------------------------------------------------- |
| Same feature module             | Relative direct implementation file (`./model`)                         |
| Another feature in same package | Authorized module entry (`../session`)                                  |
| Another workspace               | Public package name/subpath (`tinfra`)                                  |
| External consumer               | Published package export/subpath only                                   |
| Public API test                 | Public entry point (explicit test exception for package self-reference) |

Use explicit type-only imports/exports when a symbol has no value use. Handwritten TypeScript uses extensionless relative imports and re-exports, including directory entry points without an explicit `/index`; non-TypeScript assets may retain required extensions. Use Bundler module resolution for source development. The distribution build must independently produce Node-compatible ESM and declarations and verify them in clean consumers; `tsc` does not automatically rewrite extensionless imports. Do not import the current module's own barrel or the current package's facade from its own source; this can create cycles and load unrelated code. Cross-module imports must not reach implementation files even if relative imports happen to work. Group imports by external, workspace and relative origin, with type-only syntax; let the selected formatter/linter configuration enforce order rather than creating duplicate sorting tools.

### 15.2 Barrel policy

A barrel is an architectural boundary, not a convenience file. Allowed barrels: package entry, registered feature entry and explicitly registered public subpath. No barrels in arbitrary leaf folders. Barrels contain only explicit re-export declarations and comments; no declarations, computation, side-effect-only imports, plugin registration, service acquisition or initialization.

```ts
// src/session/index.ts — internal feature API
export { SessionService } from './service';
export { SessionLive } from './layer';
export type { Session, SessionOptions } from './model';
```

```ts
// src/index.ts — selected package API
export { createRuntime } from './create';
export type { Runtime, RuntimeOptions } from './model';
export { SessionService } from './session';
```

The second barrel deliberately does not export SessionLive. The root package barrel may re-export its own root-module implementation files directly; cross-feature symbols must come through that feature's authorized entry. Module internals never import their own barrel.

| Form                                            | Policy                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `export { createClient } from ...`              | Default                                                                                       |
| `export type { ClientOptions } from ...`        | Required for type-only exports                                                                |
| `export * as Http from ...`                     | Allowed only in specifically approved namespace facades with controlled target exports        |
| `export * from ...` or `export type * from ...` | Forbidden unless a reviewed generated/compatibility exception                                 |
| `export default`                                | Forbidden in library code; allowed for user config and required tool configuration interfaces |
| Self-barrel import                              | Forbidden in implementation                                                                   |

Namespace re-exports are not the same as wildcard flattening. They still load their target module and must not bring heavy optional dependencies into lightweight entry points. A new named export must be intentionally reviewed; an `export` in a private file never automatically becomes a public API. The checker uses AST analysis, not regex alone, to validate barrel forms and import resolution.

### 15.3 Public package exports and distribution

```json
{
  "name": "tinfra",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./http": {
      "types": "./dist/protocols/clients/http/index.d.ts",
      "import": "./dist/protocols/clients/http/index.js"
    }
  },
  "files": ["dist"]
}
```

Illustrative excerpt. Require explicit `exports` keys and condition paths to authorized build artifacts. The executable-only CLI registers its bin and no library exports. No wildcard subpaths, `src/*` or arbitrary `dist/*` exposure. Do not rely on package exports as a security sandbox; enforce boundaries in source and installed-consumer tests. Publish `.d.ts` and required declaration dependencies, include license/readme, and avoid shipping tests, secrets or repository tooling. ESM-only is the proposed initial format; verify the declared supported Node and Bun versions. Do not promise CommonJS compatibility or browser bundling of the infrastructure runtime. Mark `sideEffects: false` only when verified for every relevant shipped entry, not by default.

Keep root imports lightweight even in native ESM environments without tree shaking. Test cold import graphs with the built-in SDKs installed and optional runners and native helpers absent. A package that imports code from a dependency at runtime MUST declare it; a type dependency used in public declarations must also resolve correctly for consumers. Validate actual tarballs rather than relying on workspace links.

## 16. Structural rules and code quality

### 16.1 Production source limits

The following thresholds are the proposed initial mandatory baseline. Enforce them after formatting. Changing the thresholds requires a policy change approved by the maintainer, not a feature-level workaround.

| Rule ID    | Metric                                             | Limit | Enforcement               |
| ---------- | -------------------------------------------------- | ----: | ------------------------- |
| STRUCT-001 | Direct source files per feature directory          |     8 | Architecture checker      |
| STRUCT-002 | Direct child feature directories                   |     6 | Architecture checker      |
| STRUCT-003 | Combined direct source files and child directories |    10 | Architecture checker      |
| STRUCT-004 | Directory depth relative to `src/` (root depth 0)  |     4 | Architecture checker      |
| SIZE-001   | Lines per handwritten production source file       |   250 | Oxlint                    |
| SIZE-002   | Lines per handwritten production function          |    50 | Oxlint                    |
| SIZE-003   | Cyclomatic complexity per function                 |    10 | Oxlint                    |
| SIZE-004   | Nested block depth                                 |     3 | Oxlint                    |
| SIZE-005   | Function parameter count                           |     4 | Oxlint                    |
| DEPS-001   | Dependency cycles, including type edges            |     0 | Resolved dependency graph |
| TYPE-001   | Explicit `any` and unapproved unsafe assertions    |     0 | Type-aware lint / checker |
| POLICY-001 | Unapproved suppression directives                  |     0 | Architecture checker      |

Count nonblank lines including comments for file and function limits; use the documented Oxlint counting behavior of the pinned version. The code must be Oxfmt-formatted, so compressing multiple statements on one line is not a workaround. Direct entry counts include authorized barrels; count all source-bearing subdirectories, including private implementation. Reject hidden source paths and symlink-based escapes. Do not count generated build output or dependency installations as source. The root `src/` of a package follows the same feature caps unless an explicit template exception is approved. Workspace family directories (`adapters`, `integrations`), administrative roots, documentation and generated outputs use explicit role-specific policies instead of a blanket feature count. They must not be used to store hidden production code.

The architecture checker recognizes the supported web artifacts under `.tinfra/<binding>/` only when their regular, non-symlinked files and declared sources match the Tinfra ownership manifest and its hashes. Other hidden source paths and symlink escapes remain rejected. The manifest detects drift; it is not proof against a local author forging both the manifest and files.

### 16.2 Tests, fixtures and generated code

Proposed initial handwritten test limits: 400 nonblank lines/file, 100/function, 8 files and 6 subdirectories per functional test directory, 10 combined entries, depth 4 relative to the test root. Test parameter/complexity/depth exceptions are limited to test-specific central overrides; correctness, import boundaries, type safety and suppression checks still apply. The test-specific limits must be validated on the first realistic suites; a reviewed exception is preferable to obscuring a meaningful scenario. Large fixtures are data owned by a named suite, not a place to hide executable code. Generated source is exempt from handwritten size/naming constraints only through explicit manifest-backed ownership; it remains subject to syntax, types, reproducibility, safe packaging and relevant dependency constraints. Architecture tooling is handwritten production code and follows the same structural limits.

### 16.3 Coding practices

Use cohesive functions, explicit responsibilities and meaningful names. Avoid artificial delegation, sequentially numbered directories, duplicate abstractions, unnecessary generic frameworks or wrapper layers created to evade thresholds. Prefer an options object when a function genuinely has several related options; do not hide unrelated parameters merely to pass lint. Use clear control flow and exhaustive state handling. No silent catch blocks, detached promises, hidden unbounded concurrency, untracked resources, module-level I/O or global mutable registries. Maintain typed operational errors with context and cause. Use defects for programmer/invariant failures rather than pretending that every exception is a recoverable domain error. Never log secrets while constructing errors.

## 17. Effect 4 conventions

Use Effect for effectful coordination, dependency injection, typed operational failures, cancellation, concurrent scheduling, resource lifetime and platform abstractions. Use plain TypeScript for graph algorithms, pure transformations, AST manipulation, naming and other deterministic calculations. Do not wrap every arithmetic operation or helper in Effect.

| Concern             | Convention                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------- |
| Dependency identity | `Context.Service`, class pattern by default                                                  |
| Service contract    | `service.ts`, named methods with explicit Effect success/error/environment types             |
| Live implementation | `layer.ts`, `FeatureLive`; composition at boundary                                           |
| Test implementation | `FeatureTest` or descriptive alternative                                                     |
| Lifetime            | Effect Scope and acquire/release primitives                                                  |
| Time                | Effect Clock or injected clock for effectful code                                            |
| Error               | Tagged typed domain errors, explicit defect handling                                         |
| Execution           | Effect runtime at designated composition boundaries                                          |
| Public default      | Plain functions, Promise-based async, typed diagnostics; Effect opt-in for extension authors |

```ts
// service.ts — illustrative Effect 4 pattern
import { Context } from 'effect';
import type { Effect } from 'effect';
import type { Session } from './model';
import type { SessionError } from './errors';

export class SessionService extends Context.Service<
  SessionService,
  { readonly create: () => Effect.Effect<Session, SessionError> }
>()('@tinfra/runtime/SessionService') {}
```

```ts
// layer.ts — illustrative; use an effectful/scoped Layer when required
import { Layer } from 'effect';
import { SessionService } from './service';
import { createSession } from './create';

export const SessionLive = Layer.succeed(SessionService, { create: createSession });
```

Pin an Effect 4 version and confirm service, schema, Layer, error, resource and testing APIs during Phase 0. Do not mix v3 idioms and v4 APIs. Do not assume a service has no required environment if its implementation requires dependencies. Compose dependencies through layers; memoization is scoped to the appropriate layer build/runtime, not a global singleton guarantee. Use a shared managed runtime only where ownership and disposal are explicit. Do not execute `runPromise` inside reusable services or spawn detached tasks as a substitute for structured concurrency. Resolve dependencies once outside hot loops when appropriate. Keep import-time work bounded and side-effect-free. The public Promise boundary must preserve failure meaning, cancellation/AbortSignal and cleanup; do not expose raw Effect internals unintentionally.

The repository's pure modules may not import Node/Bun I/O, Docker, browser or network facilities directly. A module that needs such I/O uses an authorized platform/provider port. Tests inject deterministic clocks and in-memory providers where appropriate, and use real resources for integration/conformance where necessary.

## 18. TypeScript, lint and formatting configuration

### 18.1 TypeScript baseline

Use a common strict `tsconfig.base.json`, package-specific project configs and project references/build graph where appropriate. Pin a compiler version; declaration builds and type checks must work on a clean checkout. Bun transpilation does not replace TypeScript checking.

The standalone React Router SSR example may maintain `examples/react-router-ssr/tsconfig.json` so it can be checked independently of incompatible workspace framework dependencies. It must preserve the common strict baseline.

Illustrative baseline (validate full project-specific resolution, target and declaration settings in Phase 0):

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "forceConsistentCasingInFileNames": true,
    "module": "ESNext",
    "moduleResolution": "Bundler"
  }
}
```

Use a validated JS target compatible with the supported runtimes. Build published declarations, declaration maps if useful, and JavaScript into `dist/`; ensure composite/project-reference settings are coherent. Do not make path aliases resolve private files across package boundaries. Do not weaken strictness, add global `any` declarations or blanket exclusions to pass a build. Consider separate, explicitly justified settings for fixtures and generated artifacts. Type-only imports must be enforced. Untrusted values use `unknown` and validation. No `as unknown as T`, unchecked casts, non-null assertions or `@ts-ignore`/`@ts-nocheck` in production absent an approved narrow exception. `as const` and `satisfies` are normal safe patterns; the policy must distinguish them from unsafe casts.

### 18.2 Oxlint and Oxfmt

Oxlint is the primary linter, Oxfmt the primary formatter. Do not install competing linters/formatters for the same responsibilities without an ADR. Use central configs, no local rule weakening. Set zero warnings for required checks. Enable the pinned release's supported type-aware mode and backend (evaluate `oxlint-tsgolint` if required by that release). Keep a separate TypeScript check. The following config fragment is a starting point, not verified executable configuration:

```json
{
  "plugins": ["typescript", "import", "unicorn", "oxc"],
  "categories": { "correctness": "error", "suspicious": "error" },
  "rules": {
    "eslint/max-lines": ["error", { "max": 250, "skipBlankLines": true, "skipComments": false }],
    "eslint/max-lines-per-function": [
      "error",
      { "max": 50, "skipBlankLines": true, "skipComments": false, "IIFEs": true }
    ],
    "eslint/complexity": ["error", 10],
    "eslint/max-depth": ["error", 3],
    "eslint/max-params": ["error", 4],
    "import/no-cycle": ["error", { "ignoreTypes": false }],
    "typescript/consistent-type-imports": "error",
    "typescript/consistent-type-exports": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-unsafe-assignment": "error",
    "typescript/no-unsafe-argument": "error",
    "typescript/no-unsafe-return": "error",
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/no-floating-promises": "error",
    "typescript/no-non-null-assertion": "error"
  }
}
```

Validate rule names, option shapes, severity, type-aware activation, project resolution and disable-directive reporting against pinned Oxlint. If a desired check is unavailable, implement equivalent verification or record a reviewed limitation; never quietly omit a requirement. `oxc/no-barrel-file` can assist but does not implement Tinfra's complete named-export policy. Use AST checks for entry locations, re-export forms and forbidden statements. Unused-disable-directive reporting does not prohibit all suppressions; enforce authorization independently.

Proposed formatting choices: two-space indentation, LF, UTF-8, single quotes for TypeScript, semicolons, trailing commas where supported, line width 100. Encode actual supported options in Oxfmt; do not invent unsupported options. Naming rules use existing lint checks where reliable and checker tests otherwise. Some semantic naming decisions remain code-review requirements.

## 19. Architecture as code and AI enforcement

### 19.1 Canonical policy

Keep a versioned registry, policy schema, dependency matrix and exception list under `tooling/policies/`. This is the canonical machine-readable source; do not maintain conflicting rules in multiple places. Generate or cross-check relevant lint thresholds and dependency-cruiser rules from the policy. Config files are checked into version control and protected. A proposed minimal policy shape:

```json
{
  "version": 1,
  "production": {
    "maxFilesPerDirectory": 8,
    "maxSubdirectories": 6,
    "maxEntriesPerDirectory": 10,
    "maxFeatureDepth": 4,
    "maxFileLines": 250,
    "maxFunctionLines": 50,
    "maxComplexity": 10,
    "maxNesting": 3,
    "maxParameters": 4
  },
  "dependencies": { "defaultPolicy": "deny", "allowCycles": false },
  "barrels": { "allowWildcard": false, "allowExecutableStatements": false },
  "exceptions": []
}
```

This is Tinfra's proposed schema, not a standard Oxlint format. Registry entries identify package/family, owner, path, permitted workspace edges, feature boundaries, allowed module edges, authorized entry points, public API tier and generated roots. Validate the registry itself; unknown package/module/entry is an error. Use schema validation for policy inputs and reject unknown or invalid fields. A package that is not registered cannot be imported or published.

### 19.2 Checks and rule ownership

| Rule family   | Required checks                                                                                           | Mechanism                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| STRUCT / NAME | directory counts, depth, authorized role names and templates, no empty/escape directories                 | Filesystem checker + naming lint                              |
| SIZE          | lines, complexity, depth, parameters                                                                      | Oxlint                                                        |
| DEPS / MODULE | manifest and resolved edges, private imports, own barrels, cycles, undeclared imports, type/dynamic edges | dependency-cruiser or verified resolver + AST checker         |
| EXPORT        | allowed barrel locations, re-exports only, explicit exports/subpaths, no default/wildcards                | AST + manifest checker                                        |
| TYPE          | strict typecheck, unsafe operations, type-only imports/exports, approved type tests                       | TypeScript + type-aware Oxlint + checker                      |
| POLICY        | unauthorized suppressions, unapproved nested configs, expired/unused exceptions                           | Checker                                                       |
| API           | exported symbol/signature drift, release tag changes                                                      | API Extractor or equivalent declaration reports               |
| GEN           | manifest ownership, stale generated files, deterministic outputs                                          | Generator check + checker                                     |
| DIST          | actual package contents, consumer resolution and optional dependency isolation                            | Tarball smoke tests; publint/Are the Types Wrong? if suitable |
| UNUSED        | unused files/dependencies/internal exports                                                                | Knip with configured public/plugin entry points               |

Reuse existing AST/resolution tooling. Dependency-cruiser is the proposed graph engine; Nx is not required initially. Do not build an entire replacement compiler or linter. The checker MUST be covered by positive and negative fixtures including aliases, re-export chains, type edges, dynamic imports, symlinks, unknown modules, dependency cycles and forbidden export forms. Include a known-good minimal package that passes. Provide deterministic diagnostics with rule ID, relative path, source location when available, expected/actual value and actionable remediation; support human and JSON output; fail with nonzero exit on violations. Fail closed if policy validation or dependency analysis cannot complete. Semantic cohesion and whether a type is unnecessarily duplicated cannot always be determined mechanically; require review rather than falsely claiming total enforcement.

### 19.3 Scaffolding and exceptions

Approved root commands create role-specific structures:

```sh
bun run scaffold:package --name <name>
bun run scaffold:adapter --name <name>
bun run scaffold:feature --package <name> --name <feature>
```

The scaffold validates names, produces only needed files, registers an explicit proposed boundary, sets public entry points, manifest dependencies and relevant test locations, and runs validation. It must not silently broaden allowed dependencies or auto-approve a new policy. A maintainer approves new packages, public exports, dependency changes and architectural boundaries. Dry-run/preview mode is recommended. Avoid duplicating templates across scripts; generated skeletons are examples, not mandatory empty files.

All exceptions are narrow, centrally recorded and reviewed. Example:

```json
{
  "ruleId": "SIZE-001",
  "path": "packages/tinfra/src/sources/compiler/normalize/normalize.ts",
  "reason": "A cohesive mapping algorithm would be obscured by artificial splitting",
  "owner": "maintainer",
  "issue": "TINFRA-42",
  "expires": "2027-03-01"
}
```

An exception specifies exact scope (path and symbol if relevant), rule, reason, owner, tracking issue, expiry or documented permanent reason. Reject expired, unused and broad exceptions. Do not use wildcard exceptions as routine policy. Negative type tests may use documented `@ts-expect-error` exactly at the expected diagnostic location; verify the intended reason and ensure stale directives fail. Unapproved lint-disable comments, skips/only in committed tests, `@ts-ignore`, `@ts-nocheck` and blanket exclusions fail. Necessary test skips need explicit tracked authorization. Agents MUST NOT modify validator, rules, CI, baselines, test expectations or exemptions merely to make their own change pass.

### 19.4 Repository protection

Use CODEOWNERS and enforced GitHub rulesets/branch protection requiring applicable checks and maintainer review. Protect policies, checker, scaffolds, scripts, lock/toolchain config, tsconfig, lint config, public API reports, generated baselines, publishing settings, CI and CODEOWNERS itself. Do not grant the coding agent bypass privileges or credentials able to weaken protection. CODEOWNERS alone does not enforce approval. Require review on sensitive files and reject stale approvals when relevant changes occur; validate actual protection configuration manually before declaring Phase 0 complete. A local policy checker cannot guarantee a malicious author cannot change the checker; protected review and trusted CI are the enforcement boundary.

## 20. Testing and performance engineering

### 20.1 Test strategy

| Category     | Location                       | Purpose                                                            |
| ------------ | ------------------------------ | ------------------------------------------------------------------ |
| Unit         | `packages/<package>/test/`     | Pure algorithms, codecs, lifecycle transitions, local behavior     |
| Type         | `packages/<package>/typetest/` | Inference, semantic identities, valid/invalid APIs                 |
| Generation   | `tests/generation/`            | Generation and adapter capability scenarios                        |
| Projects     | `tests/projects/`              | Project lifecycle and cross-package workflows                      |
| HTTP         | `tests/http/`                  | Cross-language HTTP consumers and servers                          |
| Distribution | `tests/distribution/`          | Installed tarballs in clean consumers and dependency compatibility |
| Benchmark    | `benchmarks/`                  | Runtime, memory, imports, graph and type scalability               |

Keep deterministic fixtures and small language-specific services alongside their owning suite, outside production `src/`.

Vitest + the compatible Effect integration is the proposed internal test runner; validate it in Phase 0. Bun remains package manager and task runner even if tests use Node/Vitest. If the pairing is incompatible, document evidence and approve an alternative (Bun Test or equivalent) before replacing it. This internal choice does not impose a runner on consumers.

Every bug fix includes a regression test where practical. Test behavior, not incidental implementation structure. Prefer pure functions and injected layers for fast unit tests; real resource tests verify contracts, startup, readiness, cancellation, cleanup, process failures, timeouts, shared-state isolation, unsupported features and negative paths. Conformance tests must be capability-specific and reusable by third-party adapters. Prove real cross-language wire behavior with a small Go producer and TypeScript client, and later gRPC fixtures. Include negative malformed inputs and semantic ID mismatches. Bound test resources, use deterministic fixtures, avoid arbitrary sleeps, await all asynchronous assertions and collect useful diagnostics. Never retry arbitrary failed assertions merely to hide flakiness.

### 20.2 Public type tests

Use `expectTypeOf` or equivalent compile-time assertions and negative diagnostic fixtures. Required when changing inference, contract definitions, public client signatures, branded types or plugin ports. Assert exact types where meaningful, literal preservation, readonly/optional/null semantics, encode/decode differences and invalid input rejection. Run type tests with the actual TypeScript checker, not transpilation. Include installed-consumer type tests to catch declaration resolution errors. An API change that widens precise types to `unknown`/`any` is a regression unless intentionally approved.

```ts
expectTypeOf(project.services.users).toEqualTypeOf<typeof usersService>();
// @ts-expect-error - GuildId cannot be used where UserId is required
users.getUser({ id: guildId });
```

Illustrative; negative tests must fail for the intended diagnostic rather than an unrelated error. Report API and type changes in PRs. Test type generation stability and compatibility across supported TypeScript versions when declared.

### 20.3 Performance budgets

Use Tinybench or an approved equivalent for reproducible microbenchmarks; supplement with end-to-end workloads. Keep pure TypeScript reference implementations for critical algorithms where useful. Measure cold import time, startup, dependency count, heap/RSS, GC pressure, Layer construction/context lookup, graph planning, schema parsing, contract generation, client throughput and p50/p95/p99 latency, concurrency/cancellation overhead, optional observability cost and package size. Measure TypeScript checking time, memory, type instantiations and declaration size on synthetic contracts of 100, 1,000 and 10,000 operations; evaluate IDE completion latency separately where feasible.

Benchmark Node and Bun only where supported, pin versions/hardware/environment, use warmups and multiple samples, record raw data. Set regression budgets after establishing repeatable baselines; no fabricated thresholds or claims based on third-party microbenchmarks. Do not block CI on unstable noise without a defined statistical/absolute policy. Performance changes require an appropriate benchmark; preserve correctness first. No remote telemetry by default.

## 21. CI/CD and distribution

### 21.1 Stable development commands

Use root scripts as the repository's internal development interface. Commands below describe intended behavior; Phase 0 implements only those backed by real checks. Do not add placeholder scripts that always pass.

| Script                                                     | Responsibility                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `verify:fast`                                              | Format, architecture, lint, typecheck, fast unit/type tests and relevant drift checks |
| `verify`                                                   | All applicable checks, build, conformance/integration/E2E/distribution suites         |
| `verify:docs`                                              | Documentation-only iteration: docs formatting, advisory style and website build       |
| `format`, `format:check`                                   | Oxfmt write/check                                                                     |
| `lint`                                                     | Oxlint with required type-aware mode and zero warnings                                |
| `typecheck`                                                | TypeScript project graph and relevant declaration checks                              |
| `check:architecture`                                       | Canonical policy and resolved boundaries                                              |
| `check:api`                                                | Reviewed public declaration reports                                                   |
| `check:generated`                                          | Non-mutating drift check                                                              |
| `test:unit`, `test:types`                                  | Fast behavior and inference tests                                                     |
| `test:integration`, `test:conformance`                     | Real package/provider tests                                                           |
| `test:e2e`, `test:distribution`                            | User workflow and clean tarball installation                                          |
| `build`, `check:packages`                                  | Build and inspect distributable artifacts                                             |
| `benchmark`                                                | Reproducible benchmark suites                                                         |
| `scaffold:package`, `scaffold:adapter`, `scaffold:feature` | Approved structures                                                                   |

### 21.2 GitHub Actions

| Workflow            | Role                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ci.yml`            | Required PR gate: frozen install, formatting, architecture, lint, typecheck, unit/type, API/generated drift, applicable build checks |
| `integration.yml`   | Real infrastructure, provider conformance, E2E and cleanup                                                                           |
| `compatibility.yml` | Declared runtime/OS/TypeScript support and tarball consumers                                                                         |
| `benchmarks.yml`    | Baselines and critical regression analysis                                                                                           |
| `security.yml`      | Dependency, secret and relevant security checks                                                                                      |
| `release.yml`       | Reviewed versioning, build, verify and publish                                                                                       |
| `nightly.yml`       | Later: complete expensive suites and compatibility checks                                                                            |

A pull request that changes only texts, in full or since its last commit that passed the full checks, runs the checks that read them instead of the whole of `ci.yml` ([CI scopes](../../tooling/architecture/README.md)).

Provide a stable required aggregate check; ensure conditional jobs do not bypass required validation or leave status permanently pending. Initially run complete fast checks for every PR; enable affected-only execution after proving conservative graph selection. Changes to toolchain, lockfile, checker, policy, build config or shared contracts invalidate affected-only assumptions. Full suites run regularly and before release. CI should use pinned tools/actions, least-privilege tokens, concurrency cancellation for superseded runs, timeouts, explicit artifacts and deterministic cache keys. Caches are accelerators, not sources of truth. Avoid privileged execution of untrusted fork PRs. Infrastructure tests need isolated resources and cleanup even on failure. Failure artifacts should be redacted and bounded.

### 21.3 Packaging and compatibility

Build ESM JS and TypeScript declarations in dependency order. A clean consumer installs packed tarballs, not local workspace source; check all declared entry points, built-in SDK resolution without extra project dependencies, type resolution and CLI execution. Test a minimal raw/manual client without loading the installed compiler, browser or container SDKs. Verify runtime imports do not rely on TS-only aliases. Publish support matrices rather than saying all Node/Bun versions work. Target modern Node and Bun where feasible, with Linux/macOS/Windows support declared per provider after actual verification; Docker/process/browser support may differ by environment. Unsupported platforms produce explicit diagnostics.

Use Changesets for reviewed release notes and version management, with an initially synchronized fixed group for tightly coupled packages. Independent adapter versions may be introduced when compatibility contracts are mature. SemVer governs stable public APIs; before 1.0 a breaking change bumps the minor and a fix or compatible addition the patch (the `^0.x` reading of npm and Cargo); explicit IR/plugin/event/manifest schema versions are distinct from npm version numbers. A new symbol, changed inference, error taxonomy, output format or semantic behavior can affect consumers even when JS still compiles.

API tiers: **stable** (documented SemVer commitment), **experimental/beta** (documented instability), **internal** (not publicly exported). Use TSDoc release tags where supported; `@internal` is documentation, not encapsulation. API Extractor reports per published package/entry point (or verified equivalent) must be versioned and reviewed. Do not automatically accept report changes to make CI pass. A report diff is not proof of semantic compatibility.

Release workflow must verify maintainer-approved changesets, build and test the exact tarballs to publish, verify package contents and dependency versions, then publish using protected least-privilege authentication (prefer supported trusted publishing). Record release tag, source commit, changelog and artifact digests. Publication is explicit; agents do not publish or alter release credentials without authorization. License, package scope and registry ownership must be confirmed before the first public release.

## 22. Documentation and contributor contract

`website/` is the independent React site, prerendered to static HTML with Vite. It is not a Bun workspace package or a dependency of any product package. Its TypeScript lives under `website/src/` and uses `website/tsconfig.json` for DOM and JSX resolution while keeping the central lint rules. Install and build the site from `website/` with `bun install --frozen-lockfile` and `bun run build`.

When a change only touches `website/` or `.agents/skills/tinfra-docs/`, `bun run verify:docs` from the repository root (after frozen installs in the root and `website/`) replaces `verify:fast` as the local check: formatting of `website/` and `.agents/skills/tinfra-docs/`, advisory style on `website/content/docs/tinfra/**/*.md`, then the website build with its TypeScript, prerender and site checks, including links and anchors. CI remains required and runs the other checks on the pull request.

Maintain `openspec/specs/` as the canonical source for implemented capability behavior, grounded in code and tests and updated when behavior changes. Keep this document as the normative engineering and contributor guide and the preserved product vision, proposed design, requirements and roadmap; its section anchors remain valid. Requirements not repeated in a capability spec retain their original scope, phase and approval status. Future or illustrative behavior is not a claim of implementation. Focused engineering guides may be extracted later (structure, naming, type system, Effect patterns, imports/exports, testing, CI/CD, publishing) but must not contradict approved policy. Update the source policy and relevant specs together when approved. ADRs in `docs/decisions/` record context, decision, alternatives, consequences and status; accepted ADRs that supersede requirements must explicitly identify them and update the relevant canonical documents. No accidental second source of truth.

A short root `AGENTS.md` points to the relevant sections and repository commands. Optional local agent files supplement global rules without relaxing them. Contributor workflow:

1. Read the spec sections, owning README, applicable ADRs and local instructions.
2. Locate an existing owner/module and check allowed dependencies and entry points.
3. Plan the smallest cohesive change; use approved scaffolds for new boundaries.
4. Add or update relevant behavior, type, conformance and distribution tests.
5. Run focused checks, then `verify:fast` and applicable complete checks.
6. Report files changed, public/behavioral changes, tests actually run and any remaining blockers.

Never fabricate test/benchmark results, suppress errors, weaken policies, manually edit generated files, publish without permission or add speculative packages. Do not update tests or snapshots simply to match broken implementation. If a requirement is unclear or a policy exception necessary, record the issue and seek maintainer approval before altering protected design. The agent may propose an ADR but may not approve its own boundary change. Commit messages use English; Conventional Commits (`feat(http): ...`, `fix(runtime): ...`, `docs: ...`) are the proposed convention, with optional issue reference. Keep PRs focused and reviewable. The Definition of Done is successful applicable checks, complete relevant tests, public API review when changed, documented limitations and no unapproved exceptions. Do not claim completion solely because a PR passes CI if product acceptance criteria remain unmet.

## 23. Implementation roadmap and acceptance gates

Implement vertical slices rather than empty package skeletons or speculative large abstractions. The following gates are delivery milestones, not promises of current functionality. Keep a working release-quality path after each phase.

### Phase 0 — Engineering foundation and manual HTTP proof

Implement repository policies before expanding the product. Sequence:

1. Record baseline ADRs: Bun workspace + isolated installs, Effect 4 version, ESM targets, naming/exports, test runner, strict architecture. Pin tool versions and lockfile. Validate licensing/naming before publishing, not necessarily before local prototyping.
2. Create root configuration, canonical policy/registry, minimal scaffolding and `AGENTS.md`. Implement checker with positive/negative fixtures. Wire Oxlint/Oxfmt, TypeScript and dependency analysis.
3. Implement minimal core, contracts and HTTP adapter with lightweight facade. Raw HTTP access and a manually declared typed GET operation must work without compiler or managed infrastructure. Validate supported runtime schema interoperability, cancellation and errors.
4. Add unit/type tests, HTTP conformance, clean installed-package consumer test, cold-import baseline and Go HTTP fixture (or another real non-TypeScript producer).
5. Configure CI and protected policy review. Verify actual failure cases for forbidden code, and test that legitimate code passes.

**Gate:** reproducible frozen clean checkout; `verify:fast` succeeds on known-good code; intentional violations of directory/file/function limits, private imports, self-barrel imports, wildcard exports, undeclared dependencies, type errors, cycles and suppressions fail with meaningful diagnostics. Manual client type inference and runtime schema failures are proven; installed tarballs work; no compiler/browser/Docker dependency in the minimal path. Verify runner, Effect and Oxlint options rather than merely copying snippets. Do not claim support for untested runtimes or advertise future features.

### Phase 1 — Static HTTP contracts and generated clients

Implement compiler, OpenAPI subset, deterministic artifacts, drift detection and CLI `init`, `validate`, `generate`, basic `test`/`doctor` path. Preserve supported response/error semantics and raw/negative access. Demonstrate equivalent manual/imported typed operations, a Go service with authoritative OpenAPI, non-mutating conformance tests and useful failure reports.

**Gate:** same inputs produce byte-identical artifacts; malformed/unsupported features fail explicitly; stale files are detected non-mutatingly; generated type tests and a clean consumer pass. No infrastructure acquisition during static compilation. Measure onboarding target on a prepared local project.

### Phase 2 — Resource runtime and integrated tests

Implement typed symbolic references, provisioning DAG, session scopes, owned/borrowed process provider, selected Docker/Compose/Testcontainers integration, explicit readiness, cleanup and Vitest fixture integration. Add the container platform capability (`docker({ via })`, ADR 0011), a PostgreSQL resource and database types from explicit introspection (ADR 0013), the `tinfra` object with scopes (ADR 0012) and a Compose importer; no general ORM commitment. Add managed test execution only as needed through a runner port.

**Gate:** start a Go API with a database, test actual persisted state, clean up after assertion/readiness failures and cancellation, demonstrate isolation with parallel cases, reject cycles and forbidden target mutations, preserve borrowed resources. Validate leak diagnostics and recovery policy for supported providers. Reuse the same test with an external binding where capabilities allow. The same test runs unchanged from Vitest and from `node:test`, and equivalent code and Compose definitions give the same services, images, ports and environment (section 4.7).

### Phase 3 — Multi-protocol and semantic contracts

Add Protobuf descriptor import, gRPC unary client, semantic annotations and cross-language codecs, contract equivalence checks and dataflow/behavior assertions. Add browser adapter using Playwright and explicit page/request models; messaging support follows selected real needs.

**Gate:** a TypeScript test drives HTTP and gRPC services written in different languages; precision boundary fixtures preserve or explicitly reject unsafe encodings; `GuildId` is rejected for `UserId` in type tests; a web request carrying the wrong ID fails a runtime relationship assertion even when structurally valid. Report actual observed evidence rather than inferred internals.

### Phase 4 — Adaptive verification and diagnosis

Add bounded generated negative/property/stateful cases, reusable behavior contracts, correlated evidence, replay artifacts, affected test selection with conservative fallback, additional adapters justified by use cases. Integrate OpenTelemetry where available, and existing mocking/performance tools rather than recreating them.

**Gate:** reproduce a seeded failure when environment permits; demonstrate no silent learning of incorrect expected behavior; compare selective and full runs; benchmark diagnostic and execution overhead. Validate actual developer benefit with comparative scenarios.

### Phase 5 — Ecosystem and scale

Stabilize plugin contracts, more protocol/provider coverage, distributed execution if demanded, compatibility tooling, richer reporting, optional authoring SDKs or AI assistance only with validated demand. Define protocol/version/security requirements before remote execution. Support new adapters without core modification for existing capabilities.

**Gate:** conformance suite for external adapters, documented compatibility, bounded scheduling/recovery, demonstrated scalability and maintainable release process. No obligation to implement every candidate feature if evidence does not justify it.

## 24. Baseline decisions, validation requirements and references

### 24.1 Decisions introduced or reconciled in this specification

| Topic                        | Proposed baseline                                                                               | Validation / status                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Product authoring            | TypeScript declarations and tests; applications in any language                                 | User direction; native Go/Python SDKs deferred                                       |
| Optional capabilities        | Raw, manual, imported and existing clients; independent runtime and compiler                    | User direction; test minimal dependency graph                                        |
| Monorepo / tools             | Bun workspaces, Effect 4, Oxlint, Oxfmt                                                         | Working stack; pin exact versions in Phase 0                                         |
| File/function limits         | 250/50; 8 files, 6 dirs, 10 entries, depth 4                                                    | Latest proposed thresholds; supersede earlier 300/60 and 8/8 drafts                  |
| Test size limits             | 400/100 with central test policy                                                                | New proposed default; validate realistic suites                                      |
| Package structure            | `packages/tinfra` facade, explicit `@tinfra/*` adapters, `@tinfra/cli`                          | Resolves inconsistent SDK/adapter import examples; names and availability unverified |
| Compiler/runtime             | Separate dependency roots; CLI composes them                                                    | Baseline; optional parser install semantics must be tested                           |
| Type policy                  | Schema-first boundaries, type-first pure computation, nominal IDs, explicit codecs              | Effect 4 APIs and Standard Schema interop proof required                             |
| Barrel/imports               | Explicit named exports; authorized namespace facades; extensionless relative TypeScript imports | Node-compatible distribution output requires clean consumer verification             |
| Publication                  | ESM-only initially, fixed group release                                                         | Proposed; verify tarballs and supported runtime matrix                               |
| Internal tests               | Vitest + compatible Effect integration                                                          | Proposed, not yet validated                                                          |
| Codegen                      | Deterministic; commit generated clients by default, check drift                                 | Proposed; validate in Phase 1                                                        |
| First importer               | OpenAPI 3.1 subset, then explicit 3.0 support                                                   | Proposed prioritization, review with real input specs                                |
| CI/architecture              | Protected rules, AST/resolved graph, fixture-backed checker                                     | Must be implemented and verified                                                     |
| Composition root             | Immutable `tinfra` object with `use`, `bind`, `value`, `with`, `start`; names unique per scope  | ADR 0012; accepted in discussion, implementation pending                             |
| Runner independence          | Core opens scopes; Vitest and `node:test` are thin integrations                                 | ADR 0012; `node:test` is the acceptance criterion                                    |
| Container platform           | `docker({ via: 'cli' \| 'api' })` or `testcontainers()`, registered as a capability with `use`  | ADR 0011; library choice (`dockerode` version) to be confirmed                       |
| Compose                      | Static analysis for types, real `docker compose` for execution, Compose's own merge             | ADR 0013; supported subset documented, rest diagnosed                                |
| Database types               | Explicit `tinfra introspect`, versioned artifact, row types and read helpers, no ORM            | ADR 0013; never during static generation                                             |
| License / registry ownership | MIT license                                                                                     | Maintainer decision (MIT); npm scope reservation pending                             |

No exact dependency versions, performance thresholds, support matrix or package registry availability have been verified by executing a repository. Phase 0 must resolve these technical details with reproducible evidence. The illustrative configs and API examples are not drop-in tested code. Do not create a large generic engine before the first vertical proof. Any discovery that invalidates a baseline decision should result in an ADR and explicit review rather than silent deviations.

### 24.2 Research references (prior discussion and further validation)

These are references for the patterns consolidated from the previous research; they are not fresh benchmark evidence or claims that the projects share Tinfra's exact numerical rules. Review the current pinned source or documentation when implementing each integration.

**Product and infrastructure:** [Schemathesis](https://schemathesis.io/), [RESTler](https://github.com/microsoft/restler-fuzzer), [Microcks](https://microcks.io/), [Pact](https://docs.pact.io/), [runn](https://github.com/k1LoW/runn), [Testcontainers Node](https://node.testcontainers.org/), [Dagger](https://dagger.io/), [Garden](https://docs.garden.io/), [Encore](https://encore.dev/docs/ts), [Pulumi inputs and outputs](https://www.pulumi.com/docs/iac/concepts/inputs-outputs/), [oRPC](https://orpc.dev/), [Buf](https://buf.build/docs/), [Playwright fixtures](https://playwright.dev/docs/test-fixtures), [Tracetest](https://tracetest.io/), [OpenTelemetry](https://opentelemetry.io/).

**Contracts and types:** [OpenAPI](https://spec.openapis.org/oas/), [Arazzo](https://spec.openapis.org/arazzo/), [Protocol Buffers JSON mapping](https://protobuf.dev/programming-guides/json/), [Protovalidate](https://buf.build/docs/protovalidate/), [Standard Schema](https://github.com/standard-schema/standard-schema), [Effect](https://github.com/Effect-TS/effect), [Zod](https://github.com/colinhacks/zod), [tRPC](https://github.com/trpc/trpc), [TanStack Query](https://github.com/TanStack/query), [TypeScript project references](https://www.typescriptlang.org/docs/handbook/project-references.html), [Node package exports](https://nodejs.org/api/packages.html), [fast-check](https://fast-check.dev/).

**Engineering:** [Effect repository](https://github.com/Effect-TS/effect), [Playwright repository](https://github.com/microsoft/playwright), [Vitest repository](https://github.com/vitest-dev/vitest), [Testcontainers Node repository](https://github.com/testcontainers/testcontainers-node), [Zod repository](https://github.com/colinhacks/zod), [Bun workspaces](https://bun.com/docs/pm/workspaces), [Bun isolated installs](https://bun.com/docs/pm/isolated-installs), [Oxlint documentation](https://oxc.rs/docs/guide/usage/linter.html), [Oxfmt](https://oxc.rs/docs/guide/usage/formatter.html), [dependency-cruiser](https://github.com/sverweij/dependency-cruiser), [Knip](https://knip.dev/), [API Extractor](https://api-extractor.com/), [Changesets](https://github.com/changesets/changesets), [Tinybench](https://github.com/tinylibs/tinybench), [Are the Types Wrong?](https://github.com/arethetypeswrong/arethetypeswrong.github.io), [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets).

---

**Engineering principle:** Every type has an owner. Every module has a boundary. Every package has an explicit public API. Every mechanically enforceable architectural rule must be checked, and every exception must be reviewed.
