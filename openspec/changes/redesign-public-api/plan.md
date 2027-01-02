# Plan

## Scope and decisions

**Redesign the Tinfra public API for 1.0 — design approved on 2026-12-30; implementation is authorized wave by wave.**

Start here for the design, and in the [execution plan](execution-plan.md) for the order, the owners, the branches and the current progress. This change is the source of truth for the **target** API, not the current release. The [canonical specs](../../specs/), approved policies and accepted ADRs still govern shipped behavior. An approved design is not permission to change code, public entries, packages, reports, policy or version numbers.

The goal is to make the first test natural without coupling the core to every future technology. A test author should discover operations on their service, say what must hold and let a scope own cleanup. An infrastructure author should be able to see dependencies, ownership, failure boundaries and what will actually be loaded. We can make a clean break before 1.0; preserving preview shortcuts is not a goal. Preserving capabilities, type safety and control is.

**How to maintain this record:** update this change in place after each review. Keep the decision IDs stable. Update the decision, affected delta, consumer example, migration row and verification gate together. Record approval explicitly before promoting a P or resolving a Q. Do not turn silence, a prototype, an illustrative name or a green schema check into approval. Do not synchronize this design into the canonical specs during review.

### Decision register

| ID  | Status and decision                                                                                                                                                               | Authoritative proposed behavior                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D01 | Agreed direction: a small root, capability entries, `protocols`, lightweight declarations and lazy loading. The import count is not a constraint.                                 | [Distribution](specs/package-distribution/spec.md), [Kit](specs/agent-kit/spec.md)                                                                                                                                                                 |
| D02 | Agreed direction: immutable typed composition, explicit `ref`, technology-neutral `bind`, declarative network, distinct isolation and ownership.                                  | [Environment](specs/environment-lifecycle/spec.md), [containers](specs/container-infrastructure/spec.md), [relational](specs/relational-drivers/spec.md), [documents](specs/document-drivers/spec.md), [key-value](specs/keyvalue-drivers/spec.md) |
| D03 | Agreed direction: `test`, `run`, `start`; infer test bindings by default, allow explicit `needs` and dynamic context `get`. Preserve manual scopes.                               | [Environment](specs/environment-lifecycle/spec.md), [local projects](specs/local-projects/spec.md)                                                                                                                                                 |
| D04 | Agreed architecture, pending technical validation: one incremental session per run, shared acquisition per graph node, thin local transport, worker-local shorter scopes.         | [Local projects](specs/local-projects/spec.md), [recovery](specs/crash-recovery/spec.md)                                                                                                                                                           |
| D05 | Conceptually closed, pending validation: operation-first HTTP and gRPC, one consumer API for manual and generated contracts, descriptor-driven streaming.                         | [HTTP](specs/http-client/spec.md), [gRPC](specs/grpc-client/spec.md), [generation](specs/contract-compilation/spec.md)                                                                                                                             |
| D06 | Conceptually closed, pending validation: narrowing result assertions, inherited per-test cancellation, `http.transport(client)`.                                                  | [HTTP](specs/http-client/spec.md), [gRPC](specs/grpc-client/spec.md), [environment](specs/environment-lifecycle/spec.md)                                                                                                                           |
| D07 | Agreed direction: `check.*`, separate properties, composable fault values, targeted `during`, explicit retries and eventual assertions.                                           | [Shared checks](specs/behavior-checks/spec.md), [network](specs/network-survival/spec.md), [concurrency](specs/concurrent-operations/spec.md)                                                                                                      |
| D08 | Agreed direction: typed `results`, `read` observations and attempt history, composition without automatic cross-products, explicit exploration budgets and incomplete verdicts.   | [Shared checks](specs/behavior-checks/spec.md), [network](specs/network-survival/spec.md), [concurrency](specs/concurrent-operations/spec.md)                                                                                                      |
| D09 | Conceptually approved: declarative resources, typed endpoints, primary and additional clients, capability-driven extensions.                                                      | [Containers](specs/container-infrastructure/spec.md), [local processes](specs/local-projects/spec.md), [environment](specs/environment-lifecycle/spec.md)                                                                                          |
| D10 | Conceptually approved: consumer-relative routes and scoped fault injection. Acceptance requires the same test across all four topologies, including simultaneous isolated faults. | [Network](specs/network-survival/spec.md), [managed execution](specs/local-projects/spec.md)                                                                                                                                                       |
| D11 | Conceptually approved: prepare the effective database once. P11 assigns history and locking on explicitly retained owned data to the migrator.                                    | [Containers](specs/container-infrastructure/spec.md), [isolation](specs/database-isolation/spec.md), [introspection](specs/database-introspection/spec.md)                                                                                         |
| D12 | Conceptually approved: bounded readiness conditions, distinct from continuous health and job completion.                                                                          | [Environment](specs/environment-lifecycle/spec.md), [containers](specs/container-infrastructure/spec.md)                                                                                                                                           |
| D13 | Conceptually approved: public durations in milliseconds, common conversion policy and graceful shutdown before forced removal.                                                    | [Environment](specs/environment-lifecycle/spec.md), [containers](specs/container-infrastructure/spec.md), [existing TTL units](specs/keyvalue-drivers/spec.md)                                                                                     |
| D14 | Conceptually approved: data clients by capability, common cardinality vocabulary, exact document identity and typed collections.                                                  | [Data port](specs/database-driver/spec.md), [relational](specs/relational-drivers/spec.md), [documents](specs/document-drivers/spec.md)                                                                                                            |
| D15 | Conceptually approved: optional tagged SQL, driver-proven raw row shape, optional Standard Schema validation and explicit catalog generation.                                     | [Data port](specs/database-driver/spec.md), [SQL](specs/relational-drivers/spec.md), [introspection](specs/database-introspection/spec.md)                                                                                                         |
| D16 | Conceptually approved: test isolation is not per-case isolation. Account for all checkout effects, including writes under unexpected keys.                                        | [Isolation](specs/database-isolation/spec.md), [checks](specs/behavior-checks/spec.md), [recovery evidence](specs/network-survival/spec.md)                                                                                                        |
| D17 | Conceptually approved: capability-based key-value access, one bounded subscription, cancellation-safe receive and optional JSON validation.                                       | [Stores and subscriptions](specs/keyvalue-drivers/spec.md)                                                                                                                                                                                         |
| D18 | Conceptually approved: optional web model, typed native page and portable controls; independent sessions and worker-local ownership.                                              | [Browser](specs/web-driver/spec.md), [environment](specs/environment-lifecycle/spec.md), [Kit](specs/agent-kit/spec.md)                                                                                                                            |
| D19 | Conceptually approved: typed navigation and recognition, structural capabilities, explicit waits and reviewed generation.                                                         | [Web model](specs/web-model/spec.md), [browser](specs/web-driver/spec.md)                                                                                                                                                                          |
| D20 | Conceptually approved: `page.observe` for one descriptor or a named map, one action, shared HTTP validation without another request.                                              | [Browser](specs/web-driver/spec.md), [HTTP](specs/http-client/spec.md)                                                                                                                                                                             |
| D21 | Conceptually approved: attributable passive evidence, typed `source` and `networkStatus`, Chromium CDP inside the adapter, optional managed-route evidence.                       | [Browser](specs/web-driver/spec.md), [HTTP](specs/http-client/spec.md), [checks](specs/behavior-checks/spec.md), [network](specs/network-survival/spec.md)                                                                                         |
| D22 | Conceptually approved: separate body, retention and transient capture bounds, worker-first budgets and private diagnostics. Capability proof is pending.                          | [Browser](specs/web-driver/spec.md), [checks](specs/behavior-checks/spec.md)                                                                                                                                                                       |
| D23 | Agreed: discover without starting services, compile authoritative inputs and expose one typed project plus independent, executable contracts.                                     | [Compilation](specs/contract-compilation/spec.md), [projects](specs/local-projects/spec.md), [HTTP](specs/http-client/spec.md), [gRPC](specs/grpc-client/spec.md)                                                                                  |
| P01 | Approved direction: seven root values including generic `open`, seven domain entries and three runner integrations. The [symbol map](public-inventory.md) is approved (Q01).      | [Distribution](specs/package-distribution/spec.md), [environment](specs/environment-lifecycle/spec.md)                                                                                                                                             |
| P02 | Retain installed built-ins; load implementations on demand. No reliance on dependency hoisting.                                                                                   | [Distribution](specs/package-distribution/spec.md), [generation](specs/contract-compilation/spec.md)                                                                                                                                               |
| P03 | `use(plugin)`, `include(importer)`, `include(prefix, project)` and **factory-first** `value`.                                                                                     | [Environment](specs/environment-lifecycle/spec.md)                                                                                                                                                                                                 |
| P04 | One shared acquisition outcome. No implicit retries; a new explicit script request requires proven rollback.                                                                      | [Environment](specs/environment-lifecycle/spec.md), [projects](specs/local-projects/spec.md)                                                                                                                                                       |
| P05 | Explicit optional preload, separate from selection, offline preparation and ordinary demand.                                                                                      | [Projects](specs/local-projects/spec.md)                                                                                                                                                                                                           |
| P06 | `project.runtime` for advanced ownership. `await using` or manual idempotent `close()` for an environment, as settled in R3.                                                      | [Environment](specs/environment-lifecycle/spec.md)                                                                                                                                                                                                 |
| P07 | Conceptually approved: concrete HTTP faults require `once()` or `always()`; `during` scopes activation.                                                                           | [Network](specs/network-survival/spec.md)                                                                                                                                                                                                          |
| P08 | Conceptually approved: `retryOnce` inspects a discriminated attempt; transport, cancellation and programming errors are distinct.                                                 | [Network](specs/network-survival/spec.md), [checks](specs/behavior-checks/spec.md)                                                                                                                                                                 |
| P09 | Conceptually approved: compare under equivalent observed conditions, or report insufficient evidence rather than a race.                                                          | [Concurrency](specs/concurrent-operations/spec.md)                                                                                                                                                                                                 |
| P10 | **Resolved**: no generated dependencies in the configuration, project-local types, independent generation and one public import per contract.                                     | [D23](#d23--discover-and-generate-without-a-bootstrap-cycle), [compilation](specs/contract-compilation/spec.md), [projects](specs/local-projects/spec.md)                                                                                          |
| P11 | `history: 'migrator'` names the party responsible for history, not a Tinfra guarantee.                                                                                            | [Containers](specs/container-infrastructure/spec.md), [introspection](specs/database-introspection/spec.md)                                                                                                                                        |

**Maintainer decision after the parallel review of [06b6487a](https://github.com/tinfra-dev/tinfra/commit/06b6487ab83e8139a8309ded2b0b21c71f4c37d6):** A–E are conceptually approved, and the maintainer has since approved [R1–R5](#r1r5--approved-refinements). D01–D23 stand, P07–P09 retain their approval and P10 stays resolved. The P01–P06 and P11 directions above replace the earlier alternatives. Q02–Q05 record the agreed behavior. **Q01 is approved in the [public inventory](public-inventory.md) and Q06 in the [release plan](#q06--approved-release-plan).** This does not approve any individual API report, policy exception, implementation or release.

### Conflicts to settle before any cutover

| Existing rule or earlier example                                                                                                                                                                                                                                                         | Disposition for this design                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/tinfra/package.json` exposes the root and three runner entries. `unify-library-imports` puts the other capabilities at the root; `integrate-contracts-into-tinfra` names a contracts subpath. The canonical distribution and compilation specs still mention retired packages. | D01 replaces the catch-all import model. Do not resurrect old packages or create a subpath per technology. Review the export map, declaration owners and `tooling/policies/registry.json` before changing anything.                                              |
| The [product specification](../../../docs/specification/TINFRA-SPECIFICATION.md) §4.1 illustrates separate protocol paths. [ADR 0024](../../../docs/decisions/0024-command-operations-in-the-sdk.md) requires SDK/CLI/Kit parity.                                                        | Protocols own interactions, not just clients. Project automation stays in the SDK; Kit re-exports the same functions. Q01 gates the final symbol map, not the dependency direction or parity.                                                                    |
| §21.3 and `bundle-adapters-and-provision-chromium` require installed built-ins. An earlier suggestion made many SDKs optional.                                                                                                                                                           | P02 preserves installation and requires lazy evaluation. Changing to optional peers would be a separate policy decision.                                                                                                                                         |
| Earlier drafts alternated between `open(resource)` and `network.open()`.                                                                                                                                                                                                                 | P01 chooses one generic `open`. `network(options)` is inert. No second opening spelling per technology.                                                                                                                                                          |
| [ADR 0012](../../../docs/decisions/0012-tinfra-object.md) uses importer `use`, positional `start`, manual host/scope methods and explicit value dependencies. `add-stack-run-up` adds `up` and callback `use`.                                                                           | Preserve symbolic dependencies and manual control. P03 reserves `use` for plugins. Reconcile ADRs 0012–0013 before moving importers. D03 and P06 unify live handles. The old `up({ needs: [] }).use(...)` is evidence, not a second API.                         |
| Canonical fixture inference is opt-in. The active `default-test-inference` change and the current `testing()` implementation default to file-based inference. `give-tests-a-signal` models runner signals.                                                                               | D03–D04 replace **both** startup selection strategies. Only test callback parameters are inspected. Value dependencies and resource edges stay explicit. A client's private lifetime signal supplements, not mutates, the runner signal.                         |
| `atOnce` can repair an unexplained outcome by resending it. `survives` mutates `example`, resends and polls implicitly. `fail-on-crashes-*`, `point-errors-at-the-test` and `clarify-error-values` refine the branch beyond the canonical specs.                                         | D07–D08 remove hidden writes and mutations, preserve crash evidence and user call sites, and never count missed faults as passes. P08 replaces the blanket `TypeError` heuristic, not the protection against unexpected crashes.                                 |
| Earlier examples used `retryOnce(result)`, unspecified frequency and healthy serial controls for a delayed pair.                                                                                                                                                                         | P07–P09 supersede those examples. Use explicit frequency, typed attempt evidence and comparable adverse controls. A healthy resilience baseline does not replace a concurrency reference.                                                                        |
| A configuration that imports its own output cannot reliably bootstrap. Even an erased import fixes a type path that can disagree with the selected root.                                                                                                                                 | P10 is resolved by D23. Only downstream consumers depend on generated entries. The configuration remains independently loadable and type-checkable.                                                                                                              |
| [ADR 0013](../../../docs/decisions/0013-infrastructure-importers-and-database-types.md) limits generated data operations to fixtures and assertions.                                                                                                                                     | Keep that boundary. D15 adds a separate explicit SQL capability for queries a small table API cannot express. It is not a read-only guarantee, a query builder or a generic command port.                                                                        |
| [ADR 0020](../../../docs/decisions/0020-mongodb-resource-and-pubsub.md) uses filter-based document `get`, string messages and one iterator. Preview code also converts BSON IDs to strings.                                                                                              | D14 distinguishes identity from first match; D17 keeps strings by default and adds safe one-message waits to the same reader. Review the ADRs before cutover, preserving ownership and lazy drivers.                                                             |
| An earlier checkout reader filtered both tables by the expected key. A join also misses an unlinked invoice.                                                                                                                                                                             | D16 replaces both patterns. A new check ID is not a clean database. Preserve whole-table evidence even across healthy controls, retries and later cases.                                                                                                         |
| Draft [ADR 0014](../../../docs/decisions/0014-web-testing.md) proposes a typed native page and automatic first-use generation; the canonical driver and `bundle-adapters-and-provision-chromium` erase the native type for SDK independence.                                             | D18 preserves the specific adapter's native type without coupling the core or unrelated consumers to a vendor. Keep installation/provisioning policy separate (P02). D19 keeps explicit generation, consent and offline checks, not automatic live regeneration. |
| `consolidate-product-workspaces` targets `tinfra/web` for `WebModels`; `unify-library-imports` and the current generator augment the root.                                                                                                                                               | Q01 withdraws `WebModels`: models are local to their binding, so nothing augments an entry for them. No new vendor package, duplicate registry or compatibility alias. Version generated shapes and migrate both readers with the writer.                        |
| When this was decided, both shipped adapters reported bounded body capture unavailable. `page.observe` now captures bounded bodies in Chromium. The lab could read selected bodies; initial experiments suggested a mandatory proxy and a distributed budget.                            | D20–D22 require neither. Prefer passive, capability-gated capture. Keep canonical limits even for transient allocation and validate a worker before considering coordination. A successful response is not proof of origin traffic.                              |

Reconcile the named active deltas under `openspec/changes/` against the then-current canonical blocks before applying or syncing. They are evidence of overlap, not alternate sources of approval. Preserve `add-bun-test-runner`, `protect-borrowed-targets`, `expect-binding-used`, `alpha-readiness`, `clean-killed-compose-stacks` and the existing component/cache protections when rebasing the plan. No ADR is amended by this document.

### D01 — Public entries and growth rules

P01 settles the root values, domain boundaries and standalone `open(resource, options?)`. Existing runner paths are retained. The specialist names below illustrate responsibilities, not a wholesale transfer of current exports. The [public inventory](public-inventory.md) approved in Q01 gives the exact names; Q06 governs distribution and migration. No registry or package boundary is changed by this plan.

| Entry                                                  | Who imports it and why                                                                                 | Representative target names                                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `tinfra`                                               | Compose an environment, open a standalone resource, refer to outputs and handle cross-cutting failures | `tinfra`, `ref`, `template`, `open`, `TinfraError`, `ResourceError`, `CycleError`; shared composition types                      |
| `tinfra/resources`                                     | Declare what should exist                                                                              | `service`, `job`, `container`, `external`, `compose`, `network`, `postgres`, `mysql`, `mongo`, `redis`, `valkey`, `dragonfly`    |
| `tinfra/engines`                                       | Choose an execution implementation                                                                     | `docker`, `testcontainers`, `playwright`, `puppeteer` as values implementing distinct ports, not a universal engine interface    |
| `tinfra/protocols`                                     | Interact with an endpoint, define a contract or serve a peer                                           | `http`, `grpc`, `web`, data client contracts and interaction types                                                               |
| `tinfra/checks`                                        | Express properties and interpret evidence                                                              | `check`, scenario, outcome, error and report types                                                                               |
| `tinfra/codegen`                                       | Work directly with sources, portable contracts and owned artifacts                                     | `importOpenApi`, `importDescriptorSet`, `mergeContracts`, `generateServiceContract`, `generateOpenApi`, `artifacts`, `importers` |
| `tinfra/adapters`                                      | Implement an existing port and prove conformance                                                       | `defineContainerResource`, `defineRelationalDriver`, `defineSourceAdapter`, conformance suites, capability contracts             |
| `tinfra/project`                                       | Automate a configured project or the actions behind the CLI                                            | `generateProjects`, `checkProjects`, `introspectProject`, `testProjects`, `cleanProjects`, `doctorProjects`                      |
| `tinfra/vitest`, `tinfra/node-test`, `tinfra/bun-test` | Connect an installed/native runner without loading the others                                          | `vitest`, `nodeTest`, `bunTest`                                                                                                  |

Keep `@tinfra/cli` as command implementation, the matching launcher in `tinfra`, `@tinfra/kit` as an SDK consumer and `@tinfra/workspaces` as the existing separate workspace runtime distribution. No new npm package or vendor entry is requested. Review those packages' remaining surfaces separately. The table assigns responsibility, not every existing low-level helper a permanent public home.

Admit a root value only when **all** are true: technology independent, fundamental to composition or execution, no more specific owner, stable when catalogs grow, and inert at import. Types and errors follow their capability. A new protocol belongs with protocols; an engine is selected by an author, whereas an adapter port is implemented by an author. Require a separate audience, vocabulary and contract for another public entry, and an actual installation, release or versioning boundary for another distribution. Public paths do not grant new internal import edges. Preserve explicit barrels, named exports and one public home per symbol inside `tinfra`.

A configuration can need four imports. A test normally imports a runner and its project. Test the rule against 50 resource declarations, 10 engines and 15 protocols: no catalog entry should force another root export, binding overload or heavy import. A lightweight synchronous factory describes a capability. Load its implementation on first actual use, not by opening a barrel. Inspect the built ESM graph and shared chunks in clean processes, not a tree-shaken bundle. An explicit installation policy, module evaluation and acquiring a connection are three separate decisions.

### D02 — Compose descriptions, not live objects

These TypeScript examples show consumer contracts, not declarations to copy. Local type names express relationships; only approved reports determine exports. D09 settles resource-side configuration, typed endpoints and managed clients. The imported `schema` and `orders` here are independent inputs, not outputs regenerated by this configuration. All operational boundaries stay Promise-based; no obligatory Effect, casts or global plugins.

```ts
import { tinfra, ref } from 'tinfra';
import { docker } from 'tinfra/engines';
import { network, postgres, service } from 'tinfra/resources';
import { http } from 'tinfra/protocols';
import { schema } from './schema';
import { orders } from './orders';

const ready = { type: 'http', path: '/health' } as const;
const listen = { env: 'PORT' } as const;
const project = tinfra
  .use(docker())
  .bind(
    'db',
    postgres({
      schema,
      migrate: ['env', 'PGSSLMODE=disable', './shop', 'migrate'],
    }),
    { isolate: 'test' },
  )
  .bind('billing', ({ db }) =>
    service({
      command: ['./shop', 'billing'],
      listen,
      ready,
      env: { DATABASE_URL: ref(db, 'url'), PGSSLMODE: 'disable' },
    }),
  )
  .bind(
    'net',
    ({ billing }) =>
      network({
        services: { billing: ref(billing, 'url') },
      }),
    { fresh: 'test' },
  )
  .bind(
    'checkout',
    ({ db, net }) =>
      service({
        command: ['./shop', 'checkout'],
        listen,
        ready,
        env: {
          DATABASE_URL: ref(db, 'url'),
          PGSSLMODE: 'disable',
          BILLING_URL: ref(net, 'billing'),
        },
        endpoints: { url: { protocol: 'http' } },
      }),
    { client: http.bind(orders) },
  );

export default project;
```

This adapts [Go checkout](../../../examples/go-checkout/tinfra.config.ts) to a built binary and a managed proxy instead of the example's `drop-reply` process. Both services must see the **same test copy**. For independent databases, bind `catalogDb` and `ordersDb` separately, point each service at its own `ref`, and connect Orders to Catalog via its endpoint. The graph, not declaration order or test destructuring, determines startup. A `dependsOn` edge expresses ordering without a value. Cycles remain invalid; `port()` can choose a number early, not reserve a socket exclusively.

- `tinfra.configure({ cleanupTimeoutMs: 90_000 })` returns a new project with one cleanup deadline. The original object and its descendants keep their own settings. The same method accepts the optional project limits in R2; it never grants permissions. With defaults, start directly at `tinfra.use(...)` or `tinfra.bind(...)`.
- `use(plugin)` installs a scoped capability on a new builder. `include(compose(files))` incorporates an importer without renaming its resources; `include(prefix, project)` prefixes a distinct project. `pipe(step)` composes typed steps. A duplicate in the same scope fails. `with(overrides, { plugins })` derives a child; re-resolve references by logical name, recompute its type and recheck ownership, grants and outputs. Never reuse a displaced factory's disposer or authorization.
- `bind(name, definition | (handles => definition), options?)` accumulates a literal key and actual outputs plus an inferred client. Schema, migration, database and collection semantics belong to the relevant capability. A generic client factory consumes matching outputs and lifecycle context without adding protocol-specific binding overloads. Shared concerns include isolation, freshness, retention, readiness and source. Connection creation can be lazy.
- `ref(handle, key)` is symbolic and statically restricted to valid outputs; `template` composes symbolic values. Only acquired bindings contain real URLs. `ref(net, 'billing')` selects the named proxy address; `net.url.billing` is its acquired view, not a second upstream. An `external` replacement borrows an endpoint, never its lifecycle.
- A resource can provide a typed local view of its lease instead of handing application code just its string outputs. The process using it owns the view, one per test by default, without an explicit `fresh`. Only the string outputs can cross the process boundary. `get('net')` returns the controller; a service using `ref(net, 'billing')` receives only its address. This is a resource capability, not a network-specific branch in the runtime. `open(network(...))` retains `invalid_network` diagnostics.
- `isolate` creates a private database from one prepared template. `fresh` starts a new owned instance. `keep: 'on-failure'` is retention of eligible isolated databases, not a scope. Preserve existing exclusions, shortest-scope propagation, disposal order, readiness bounds and failure reporting in [database-isolation](../../specs/database-isolation/spec.md). An isolated dependency does not imply a fresh database server. No resets, migrations, isolation or cleanup of borrowed resources by Tinfra.

Keep `value(name, factory, options)` (P03). With contextual dependencies, the factory must inform `dispose`, not the reverse. The options-first alternative lost inference in the TypeScript probe below.

```ts
import { Pool } from 'pg';

const withSql = project.value('sql', ({ db }) => new Pool({ connectionString: db.url }), {
  scope: 'test',
  needs: ['db'],
  dispose: (pool) => pool.end(),
});
```

### D03 — One acquisition model, three owners

This example uses D02's handwritten inputs. For a project with generated clients, import the single typed `project` from D23 instead. Neither fixture selection nor the runner call changes.

```ts
import { vitest } from 'tinfra/vitest';
import { expect } from 'vitest';
import project from './tinfra.config';

const test = project.test(vitest);
test('creates an order', { timeout: 30_000 }, async ({ checkout: api, db }, { get }) => {
  const order = await api.client.createOrder.call({
    headers: { 'idempotency-key': crypto.randomUUID() },
    body: { totalCents: 4200 },
  });
  expect(order.orderId).toBeGreaterThan(0);
  expect((await get('db')).url).toBe(db.url);
});
```

The same contract works with `project.test(nodeTest)` and `project.test(bunTest)`, preserving native options, filtering, retries and reporting. `test('checkout', { needs: ['checkout', 'db'] }, importedTest)` bypasses parsing and narrows the first argument. A function imported from another file with a readable signature also works without `needs`. `get` belongs to the second argument, not the bindings. A binding called `get`, `signal` or `close` is legal. Dynamic access must not open another environment.

Inspect the original callback **before wrapping** it. Parse the first parameter from `Function.prototype.toString.call(fn)` with a syntax parser and cache successful signature analysis by function identity in a `WeakMap`; validate names against the current project, not the cache. `{ api: users }` selects `api`; `()` and `{}` select nothing. For rest, computed keys, a whole-object parameter, native/bound/opaque or unsupported transformed functions, request explicit `needs`. Never run the callback to discover dependencies, fall back to all resources, parse arbitrary value factories, inspect the test file or install a fixture transform. Do not claim to recover TypeScript types from JavaScript. Contextual typing can offer the catalog to the inferred parameter; exact selection is checked at runtime. Literal `needs` can enforce a narrower static `Pick`.

```ts
const url = await project.run({ needs: ['checkout'] }, async ({ checkout }, { signal }) => {
  const response = await fetch(`${checkout.url}/health`, { signal });
  if (!response.ok) throw new Error(`Health check: ${response.status}`);
  return checkout.url;
}); // The scope is closed. The returned string is not a live service lease.

await using env = await project.start({ needs: ['checkout'] });
const api = env.values.checkout;
const [db, net] = await env.get(['db', 'net']);
```

The following slices specify type relationships, not a second builder. `B` is the map of resolved values, not definitions. `test` is runner-owned, `run` callback-owned, `start` caller-owned. `await using` suffices; `close()` is the manual alternative, not a second obligation. Both address the same idempotent release. R3 settles overlap, failure and interruption without an extra method. Allow `needs: []` for a cold handle.

```ts
type Key<B> = keyof B & string;
interface Access<B> {
  get<K extends Key<B>>(name: K): Promise<B[K]>;
  get<const K extends readonly Key<B>[]>(names: K): Promise<{ readonly [I in keyof K]: B[K[I]] }>;
}
type Context<B> = Access<B> & { readonly signal: AbortSignal };
type TestBody<B, K extends Key<B>> = (
  values: Pick<B, K>,
  context: Context<B>,
) => void | Promise<void>;
interface Register<B, RunnerOptions extends object> {
  (name: string, fn: TestBody<B, Key<B>>): void;
  (
    name: string,
    options: RunnerOptions & { readonly needs?: never },
    fn: TestBody<B, Key<B>>,
  ): void;
  <K extends Key<B>>(
    name: string,
    options: RunnerOptions & { readonly needs: readonly K[] },
    fn: TestBody<B, NoInfer<K>>,
  ): void;
}
type Selection<B, K extends Key<B>> = {
  readonly needs: readonly K[];
  readonly signal?: AbortSignal;
};
interface ScriptSurface<B> {
  start<K extends Key<B>>(
    options: Selection<B, K>,
  ): Promise<
    Access<B> &
      AsyncDisposable & {
        readonly values: Pick<B, K>;
        close(): Promise<void>;
      }
  >;
  run<K extends Key<B>, R>(
    options: Selection<B, K>,
    fn: (values: Pick<B, K>, context: Context<B>) => R,
  ): Promise<Awaited<R>>;
}
```

Keep the three concrete lifetimes: `session`, `suite` (file), `test` (attempt). JavaScript session **values** are process/registry-local, not host-wide singletons. Do not add a worker or scenario scope just because §7.3 reserves the terms. P06 keeps `project.runtime.host(...)` and `project.runtime.session(names)` for advanced integrations with `session.suite(names)`, `suite.test(names)` or `session.test(names)`, `values`, `close` and async disposal. Child scopes cannot bypass authorization. Closing a client, stopping a service and releasing its environment are different responsibilities.

### D04 — Incremental runtime and local coordination

One run owns one growing session. `project.start`, `project.run` and test adapters reuse the same engine, not a public `up()` stack inside the host. A stack currently spans all three scopes; sharing it would also share test values and private copies. Creating another session on each extension would split Compose projects and workspace connections.

1. Validate names, capabilities, scope restrictions and transitive closure. Reuse `plan`, `select`, `closure`, `scopedPlan` and the existing platform ports. The pure graph remains independent of HTTP and runners.
2. In the runtime, coalesce **each graph node within the owning scope**. Reserve one in-flight acquisition before yielding; waiters share its result. Distinct ready nodes run concurrently under the existing bound, never a global acquisition queue. Same-name bindings in separate runs or private scopes are different instances.
3. Generalize `runtime/environment/core/scopes/on-demand.ts`, `hostState` and the acquisition work of `withSession` to extend one lifetime. Run acquisitions in the host scope, register owned leases before readiness, publish only ready outputs, and invalidate terminal failures. Preserve `prepareIsolated`, worker `fork`/`enterResources`, `withClients`, value `build`, and `closeLifetime` semantics. Use Effect 4 `Scope`, `acquireRelease`, `Deferred` and scoped fibers at registered boundaries. No new public Effect types or duplicated Promise implementation.
4. In the test-run integration only, expose a loopback HTTP request for permitted bindings. Authenticate with an ephemeral per-run token, validate requests and restrict output disclosure. Never give the token to service children, logs, kept files or other runs. Audit `runtime/resources/processes/child.ts` environment inheritance. No remote control plane, external broker, heartbeats, manual refcounts or worker release RPCs. The host owns shared resources until the run ends.
5. Each worker loads its own configuration and creates scoped clients, SQL pools, isolated copies and dependent services locally. Cancelling one wait does not cancel shared startup. Cancelling a test ends its calls and local scope. Cancelling the run interrupts outstanding host work, drains workers and closes the host. Cleanup receives its own deadline; the first failure and cleanup errors both survive. Abrupt death is not normal disposal; prove existing reaper, sweep and POSIX process-group protections.
6. Replace static `Runner.outputs()` delivery with an acquisition capability. Retire only selection-related code in `project/test-run/{infer-needs,plan}.ts`, temporary plans/loaders in `launchers/files.ts`, Node `registerHooks`, Bun's fixture transform, Vitest planning/transform, `LaunchPlan` and duplicate command paths once equivalent coverage exists. Preserve native configuration, file selection, generation/drift gates, logs/redaction, readiness, kept databases and usage expectations. No permanent dual runtime.

**Evidence, not acceptance:** the independently reported prototype against `tinfra@0.10.0` used `up({ needs: [] })`, `stack.use`, loopback HTTP, shared promises, `Function.prototype.toString`, a TypeScript parser and `WeakMap`. The author reported 18 positive tests on Vitest 5.1.2, Node 24.22.1 and Bun 1.5.0 with two workers per runner, real HTTP services and local values: no duplicate starts, transitive requests, imported callbacks, dynamic access, filtering, cleanup on errors and one disappearing waiter. This is not a Tinfra release test. It did not establish Docker/Compose behavior, PostgreSQL isolation, all lifetimes, distributed cancellation, typing or host-crash recovery. The phased gates below are required even if the prototype stays green.

### D05–D06 — One operation surface for HTTP and gRPC

Use `tinfra/protocols`, not a client-only namespace: it also defines contracts, serves peers and describes protocol faults. Select the operation first, then the intent. The operation is an object, not a function with a surprising `Function.prototype.call`. A manual and a generated operation must be interchangeable. Neither a transport helper nor a callable `then` may capture an operation ID.

```ts
import { http } from 'tinfra/protocols';
import { z } from 'zod';

const failure = z.object({ error: z.string() });
export const orders = http.define({
  createOrder: {
    method: 'POST',
    path: '/orders',
    input: {
      headers: z.object({ 'idempotency-key': z.string().min(1) }),
      body: z.object({ totalCents: z.number().int().positive().max(2_147_483_647) }),
    },
    responses: {
      201: z.object({ orderId: z.number().int(), invoiceId: z.number().int() }),
      400: failure,
      409: failure,
      500: failure,
      502: failure,
    },
  },
});
```

```ts
const raw = http.client({ baseUrl });
const health = await raw.get('/health'); // Fetch Response, even on non-2xx
const api = http.client({ baseUrl, contract: orders });
const input = { headers: { 'idempotency-key': crypto.randomUUID() }, body: { totalCents: 4200 } };
const created = await api.createOrder.call(input);
const conflict = await api.createOrder.result({ ...input, body: { totalCents: 4201 } });
const message = conflict.expectStatus(409).data.error;
```

`http.define` preserves literal method, route and status keys. Declare `input.path`, `query`, `headers` and `body` only where applicable, each a Standard Schema; preserve optional locations and input/output transforms. Use `{id}` in new path examples. `responses: { 204: undefined }` means an empty response, not null. `http.merge(a, b)` combines disjoint **executable** contracts and rejects duplicate IDs even if identical; portable assembly remains in `tinfra/codegen`.

```ts
type RequestOptions = { readonly signal?: AbortSignal; readonly timeoutMs?: number };
type CheckedOptions = RequestOptions & { readonly validateRequest?: never };
type SkipValidation = RequestOptions & { readonly validateRequest: false };

// I = locations, locations | undefined (all optional), or undefined (no input).
type CheckedArgs<I> = [I] extends [undefined]
  ? [options?: CheckedOptions]
  : undefined extends I
    ? [input?: I, options?: CheckedOptions]
    : [input: I, options?: CheckedOptions];

type InvalidInput<I> = { readonly [K in keyof NonNullable<I>]?: unknown };
type ExchangeArgs<I> =
  | CheckedArgs<I>
  | ([I] extends [undefined]
      ? never
      : [input: InvalidInput<I> | Extract<I, undefined>, options: SkipValidation]);

type Assertable<R extends { readonly status: number }> = R & {
  expectStatus<S extends R['status']>(status: S): Extract<R, { status: S }>;
};
interface HttpOperation<
  I extends object | undefined,
  Success,
  R extends { status: number },
  Evidence,
> {
  call(...args: CheckedArgs<I>): Promise<Success>;
  result(...args: CheckedArgs<I>): Promise<Assertable<R>>;
  exchange(...args: ExchangeArgs<I>): Promise<Evidence>;
}
```

`call` returns validated 2xx data or throws. `result` returns typed `{ status, ok, data, response, body }` including declared failures. `expectStatus` returns the **whole narrowed branch**, not a mutation of the original variable: an inferred receiver with `asserts this` hits TS2775. No second request or runner matcher is needed. A mismatch names the operation, route template, expected and actual states, not payloads. An undeclared status, invalid media type, malformed JSON or schema mismatch rejects both modes with the appropriate public error (`HttpStatusError`, `HttpResponseParseError`, `HttpValidationError`).

`exchange` is diagnostic evidence, not an unread raw response. It additionally accepts intentionally invalid input only with `{ validateRequest: false }`; preserve location structure and all wire, numeric, origin, credential and size limits. Retain `requestValidation` and `responseValidation` separately. Use the same raw interface via `http.transport(api)` when bypassing the contract itself. No `api.transport` property competes with the customer's `transport` operation.

```ts
const invalid = { ...input, body: { totalCents: 'not a number' } };
const evidence = await api.createOrder.exchange(invalid, { validateRequest: false });
assert.equal(evidence.requestValidation, 'skipped');
assert.equal(evidence.response.status, 400);
```

The second tuple permits missing locations or wrong values **only within declared locations**. A required operation still needs an input object. For optional locations use `undefined` before options when omitting the input; for input-free operations only ordinary options are valid. A widened boolean cannot opt in. `validateRequest?: never` also excludes bypass options supplied through variables with otherwise compatible `signal` or `timeoutMs`. Never honor a bypass on `call` or `result` from untyped JavaScript.

```ts
// A valid key is essential. Go rejects a missing key before it decodes the JSON.
const broken = await http.transport(api).request('/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
  body: '{"totalCents":4200} trailing',
});
assert.equal(broken.status, 400);
assert.deepEqual(await broken.json(), { error: 'invalid JSON' });
```

The trailing bytes exercise the second decode in [Go's parser](../../../examples/go-checkout/go/main.go), not the shared invalid-key/total error. All HTTP modes reuse transport configuration and reject cancellation or missing transport responses. No hidden network retry.

**Generation from a clean checkout.** The current [configuration loader](../../../packages/tinfra/src/project/config/load.ts) executes the trusted configuration through [Vite](../../../packages/tinfra/src/project/config/file.ts) before [planning](../../../packages/tinfra/src/project/generation/context.ts). A static value import of a generated module, even through a helper, can stop `generate`, `--check` and `test --generate` before any source is selected. The [methods test](../../../tests/projects/methods/methods.test.ts) switches configurations and the [external runner](../../../tooling/external/src/runner/generation.ts) temporarily strips the import. Neither workaround is the intended consumer workflow. Committing generated files alone does not solve regeneration after deletion or an incompatible upgrade.

1. Load a single unchanged configuration from authoritative inputs: source declarations, local documents, framework source or a complete local descriptor set, plus handwritten code. Declare the managed client **without a runtime dependency on generated outputs**. Do not require resolving those modules even for an unselected binding. Do not assume a literal dynamic import is invisible to a bundler.
2. Resolve one project and effective output root (command override, project configuration, then `.tinfra`). Plan from sources. `generate` emits owned ESM, declarations, validators and metadata; `generate --check` and SDK checks compare data without evaluating generated code or writing project outputs or caches. Missing or stale output is drift, not a configuration import failure. Real configuration errors, missing sources and ownership conflicts remain errors. No temporary edits, empty stubs, broad module-error catches, live introspection or hidden generation.
3. Generate before consumer type checking on a fresh checkout. Ordinary managed tests validate freshness before acquisition. `test --generate` completes generation before acquisition and stops on failure. Only execution resolves the selected contract or descriptors in the worker by project, binding, protocol and effective root, then uses the common `http.bind` or `grpc.bind` behavior. Never reuse stale cached modules across regeneration. Direct imports of ready contracts remain valid in downstream consumers and manual contracts remain independent.

**P10 — resolved.** Associate the client with its binding's authoritative `source`, not a caller-chosen generic, a generated file import or a package-wide type registry. D23 defines the consumer entries, selection and CI behavior.

```ts
// tinfra.config.ts: identical before generation, after generation and after deletion.
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { http } from 'tinfra/protocols';

const api = service({
  command: ['node', 'server.js'],
  listen: { env: 'PORT' },
  ready: { type: 'http', path: '/health' },
});
export default tinfra.bind('api', api, {
  source: { kind: 'openapi', files: ['openapi.yaml'] },
  client: http.bindGenerated(),
});
```

For a local descriptor set the corresponding declaration is `source: { kind: 'protobuf', descriptor: 'proto/service.binpb' }` with `client: grpc.bindGenerated({ service: 'fixture.Tree', security })`. Check the exact service against the input set, retain its wire identity and require explicit transport security. A missing descriptor is an input error. By contrast, the next example uses a service descriptor supplied independently of the project, not a deep import from Tinfra's output.

```ts
import { grpc } from 'tinfra/protocols';
import { Tree } from './tree-descriptor.js';

const security = { kind: 'insecure' } as const; // Explicit local test transport only.
await using tree = grpc.client({ baseUrl: 'http://127.0.0.1:50051', service: Tree, security });
const result = await tree.get.result({ value: 1n }, { timeoutMs: 2000 });
const node = result.expectCode(grpc.status.OK).data;
await using stream = tree.watch.open({ value: node.value });
for await (const event of stream) consume(event);
(await stream.done).expectCode(grpc.status.OK);
```

`grpc.bind(Tree, { security })` creates the managed equivalent. `services: { users: UsersService, billing: BillingService }` groups multiple descriptor values on one channel without changing their wire names. Preserve TLS and Unix sockets, presence, oneof, `bigint`, metadata and trailers. Keep `grpc.serve`, `grpc.handle` and advanced registry lookups; generic declarations of unknown messages are not proof of wire compatibility. Unary `call` requires a decodable success; `result.expectCode(OK)` requires the same. A non-OK branch can retain optional data and a decode error. A status inside an application message is not a transport verdict. Streaming uses `open`, not `call`; server and bidi handles iterate, client and bidi handles `send`, client `finish` returns a reply, bidi `end` half-closes. Keep `cancel`, disposal, quiet caller cancellation, terminal `done`, deadline and `StreamCallError` behavior. `done.expectCode` means asserting on **awaited** terminal evidence, not a method on a Promise.

Managed requests, raw transport, RPCs and streams use a lightweight per-attempt view over a reusable transport. Combine the test lifetime, explicit signal and per-call timeout; no mutable signal on the shared client, no obligatory ambient context. Aborting one call never aborts its siblings. Normal test exit cancels outstanding work independently of the runner's signal. Keep Bun's actual limitation: without a runner signal, the current adapter can only derive an early timeout from a supplied test timeout. No cross-process sharing of sockets or clients.

### D07–D08 — Check observable properties

`import { check } from 'tinfra/checks'`. Use ordinary objects, not a scenario builder. `given({ id, input, signal })` prepares local data; its awaited result is `data` (otherwise the input). `run` performs an action and returns evidence; `read` selects comparable observations; `verify` states the invariant with ordinary assertions. These checks do not infer business correctness from an HTTP status. Repetitions within a case share the same intent; different cases get different IDs. Only the test can ensure the application's data is appropriately isolated or filtered.

| Operation                                                                              | Input and verification contract                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `check.idempotency({ run, read?, verify, faults?, ... })`                              | Healthy control, sequential duplicate, concurrent duplicate. `verify` receives `mode`, nonempty readonly `results` in submission order, optional `state` and observed `fault`. No automatic equality of bodies.                                  |
| `check.resilience({ faults, run, read?, retryOnce?, verify, ... })`                    | Healthy control then discovery or targeted injection. Read before any replay. `verify` sees fault, history and final response/state. With `retryOnce` the last answer must be accepted. Terminal transport failure rejects with history instead. |
| `check.concurrency({ given?, run: { a, b }, read, verify?, attempts?, faults?, ... })` | Exactly two named operations. Compare accepted identities and the projection, including any selected response fields, against both stable orders. `verify` also checks an invariant in each order and pair. No automatic repair.                 |
| `check.eventually(assertion, { timeoutMs, stableForMs?, signal? })`                    | Repeat only the supplied assertion/observation. Stability is sampled for the requested interval, not guaranteed between polls.                                                                                                                   |

```ts
type AssertionResult = boolean | void | Promise<boolean | void>;
type Verify<Context> = (context: Context) => AssertionResult;
type Eventually = (
  assertion: () => AssertionResult,
  options: {
    readonly timeoutMs: number;
    readonly stableForMs?: number;
    readonly signal?: AbortSignal;
  },
) => Promise<void>;
type Repetitions<R> =
  | { readonly mode: 'single'; readonly results: readonly [R] }
  | { readonly mode: 'sequential' | 'concurrent'; readonly results: readonly [R, R] };
type Replies<Ops extends Record<string, (ctx: never) => unknown>> = {
  readonly [Name in keyof Ops]: Awaited<ReturnType<Ops[Name]>>;
};
type Budget = {
  readonly maxScenarios?: number;
  readonly maxInjections?: number;
  readonly timeoutMs?: number;
};
type Verdict = 'passed' | 'failed' | 'incomplete';
type CheckContext = { readonly id: string; readonly signal: AbortSignal };
type WithData<D> = CheckContext & { readonly data: D };
type RunPair<D, Returns extends Record<string, unknown>> = {
  readonly [N in keyof Returns]: (ctx: WithData<D>) => Returns[N];
};
interface PairScenario<D, Returns extends Record<string, unknown>, Observation> {
  given: (ctx: CheckContext) => D | Promise<D>;
  run: RunPair<NoInfer<D>, Returns>;
  read: (
    ctx: WithData<D> & { readonly results: Replies<RunPair<D, Returns>> },
  ) => Observation | Promise<Observation>;
  verify?: Verify<{
    readonly results: Replies<RunPair<D, Returns>>;
    readonly state: NoInfer<Observation>;
  }>;
}
```

`PairScenario` shows the prepared-data case only. Without `given`, data defaults to the input or `undefined`. Validate exactly two keys before any I/O, including for dynamic JavaScript; preserve inference for both results rather than widening them to a common type. Validate the public overloads with both synchronous and asynchronous `given` and `read`.

**Outcomes.** Every check reads outcomes the same way, as [behavior-checks](specs/behavior-checks/spec.md) says. A non-ok HTTP answer below 500 is a refusal and from 500 up it is a crash. gRPC statuses are split by code: `UNAVAILABLE`, `INTERNAL`, `UNKNOWN`, `UNIMPLEMENTED`, `DATA_LOSS`, a server's `DEADLINE_EXCEEDED` and a `CANCELLED` nobody asked for are crashes. `RESOURCE_EXHAUSTED` is a refusal only with trailers; without them the check fails, because the server may have done the work. Any other thrown value fails the check as itself. A fault excuses only an answer that it explains: HTTP 502, 503 or 504, or the gRPC equivalents, when it failed a call or still held it. A 500 always fails. An author who wants a domain error to count as a refusal catches it in `run` and returns `new Response(null, { status: 409 })`. There is no option for this.

**Assertion verdicts.** Await the return value, as the existing `survives` check does for `false`. `true` or a completed assertion returning `undefined` passes. A synchronous or resolved `false` fails `verify` immediately, as does a throw or rejection. Report the callback and cause; do not silently poll it. Other return values are invalid, not truthy passes. `read` returns data: `false` there is not a failed assertion.

Only `check.eventually` polls. A false result or failed assertion is a failed sample, resetting stability but not the deadline. Await each sample before the next. An assertion timeout rejects with the last failure, distinct from cancellation or an exhausted exploration budget. A late success cannot reverse the verdict.

```ts
await check.eventually(async () => (await countInvoices(id)) === 1, {
  timeoutMs: 5000,
  stableForMs: 1000,
});
```

Use the following fragments inside a managed test receiving `checkout`, `net`, `db` and the test `signal`. As in the [existing SQL reader](../../../examples/go-checkout/persisted.ts), read both tables independently. Run one case at a time against the private copy, with no background writer between observations (D16). `CheckContext` is illustrative; the explicit signal also propagates a shorter check deadline.

```ts
const submit = ({ id, signal }: CheckContext, totalCents = 4200) =>
  checkout.client.createOrder.result(
    {
      headers: { 'idempotency-key': id },
      body: { totalCents },
    },
    { signal },
  );

const snapshot = async () => ({
  invoices: await db.client.find('invoices'),
  orders: await db.client.find('orders'),
});
type Baseline = Awaited<ReturnType<typeof snapshot>>;

// This fixture is append-only. A changed or deleted old row is a violation too.
function additions<R extends { readonly id: number }>(before: readonly R[], after: readonly R[]) {
  const prior = new Map(before.map((row) => [row.id, row] as const));
  const added: R[] = [];
  for (const row of after) {
    const old = prior.get(row.id);
    if (old === undefined) added.push(row);
    else {
      assert.deepEqual(row, old);
      prior.delete(row.id);
    }
  }
  assert.equal(prior.size, 0);
  return added;
}

const read = async ({ id, data }: WithData<Baseline>) => {
  const now = await snapshot();
  return {
    key: id,
    invoices: additions(data.invoices, now.invoices),
    orders: additions(data.orders, now.orders),
  };
};
const purchase = { given: snapshot, run: submit, read, signal };
type PurchaseState = Awaited<ReturnType<typeof read>>;
const invoiceFor = (key: string, id: number) => ({ id, idempotency_key: key, total_cents: 4200 });
function verifyPurchase(state: PurchaseState, order: { orderId: number; invoiceId: number }) {
  assert.deepEqual(state.invoices, [invoiceFor(state.key, order.invoiceId)]);
  assert.deepEqual(state.orders, [
    { ...invoiceFor(state.key, order.orderId), invoice_id: order.invoiceId },
  ]);
}

await check.idempotency({
  ...purchase,
  verify({ results, state }) {
    const order = results[0].expectStatus(201).data;
    for (const r of results) assert.deepEqual(r.expectStatus(201).data, order);
    verifyPurchase(state, order);
  },
});
```

The reader runs once after a whole pair, not between concurrent calls. A resilience reader instead returns a snapshot per submission. It cannot freeze the server, prove a commit by itself or count retries hidden inside another process. Use a fresh projection, not a mutable reference that will change later. `check.eventually` is explicit when the application writes asynchronously.

**Targeted recovery (P07–P08).** Replace the Go example's custom proxy, not the real Billing service. A 502 alone proves neither a lost reply nor an inserted invoice. Check the upstream 201, the intervening rows and the exact invoice linked by the recovered order.

```ts
const faults = http.faults(net);
// Only this scenario's own request: a late call from an earlier one carries another key.
const own = (request: FaultRequest, { id }: { readonly id: string }) =>
  request.headers['idempotency-key'] === id;
const lost = faults
  .loseReply({
    service: 'billing',
    method: 'POST',
    path: '/invoices',
    status: 201,
    when: own,
  })
  .once();

await check.resilience({
  ...purchase,
  faults: lost,
  retryOnce: (a) => a.kind === 'response' && a.result.status === 502,
  verify({ attempts, result, state, fault }) {
    const order = result.expectStatus(201).data;
    verifyPurchase(state, order);
    if (!fault) return; // Healthy control only. A missed injection cannot satisfy this check.
    assert.equal(fault.upstreamStatus, 201);
    assert.equal(attempts.length, 2);
    const [first] = attempts;
    assert.equal(first.kind, 'response');
    assert.equal(first.result.expectStatus(502).data.error, 'billing unavailable');
    assert.deepEqual(first.state.invoices, [invoiceFor(state.key, order.invoiceId)]);
    assert.deepEqual(first.state.orders, []);
  },
});
```

A targeted `const first = await lost.during(() => submit(ctx))` needs no campaign. Outside a check there is no scenario `id`, so `when` compares with the key the test sends, or is omitted on a network that only this test uses and activates once. Observe SQL after the callback, then call `submit(ctx)` with the same key outside the activation. To combine with repeated submissions, pass that same inert value as `faults: lost` to `check.idempotency`. An injected pair passes only if both clients answer: with a 201 and a 502 nobody can prove which one lost the reply, so the check is `incomplete`. An application that answers 502 tests that fault in `check.resilience`, one submission at a time.

**Adverse comparison (P07, P09).** Two different totals contend for one key. Compare response status **by operation**, plus stable business data, not generated IDs from different control runs.

```ts
const slow = http.faults(net).latency({ service: 'billing', delayMs: 100, when: own }).always();
await check.concurrency({
  given: snapshot,
  run: { small: (ctx) => submit(ctx, 4200), large: (ctx) => submit(ctx, 4201) },
  faults: slow,
  read: async (ctx) => {
    const { invoices, orders } = await read(ctx);
    const { small, large } = ctx.results;
    return {
      codes: [small.status, large.status],
      invoices: invoices.map(({ total_cents }) => total_cents),
      orders: orders.map(({ total_cents }) => total_cents),
      linked: orders.every(({ invoice_id }) => invoices.some(({ id }) => id === invoice_id)),
    };
  },
  verify: ({ results, state }) => {
    assert.deepEqual(state.codes.toSorted(), [201, 409]);
    const paid = results.small.status === 201 ? 4200 : 4201;
    assert.deepEqual(state.invoices, [paid]);
    assert.deepEqual(state.orders, [paid]);
    assert.ok(state.linked);
  },
  attempts: 20,
  budget: { maxScenarios: 24, timeoutMs: 10_000 },
  signal,
});
```

`verify` ties the stored total to the operation that got the 201, in each order and in each pair. For this fixture a stable small-first order yields `[201, 409]` and `[4200]`, the reverse `[409, 201]` and `[4201]`. Both answering 201 is unexplained even if only one order exists. A pass covers observed trials, not every interleaving, real server overlap or linearizability. [ADR 0029](../../../docs/decisions/0029-deterministic-scheduling.md) retired the deterministic kernel because its comparison on known Go fixes added no verdicts. No scheduler revival or exact replay promise is part of this proposal.

**Crash detection is independent of `read`.** With a projection of totals alone, `[201, 500]` can have the same accepted operation and `[4200]` as `[201, 409]`. Preserve the `atOnce` crash guard: an unexpected 5xx still fails with `operation_crashed` evidence, even if its schema is declared, its body never arrives or subsequent pairs match. Preserve independent mismatch evidence too. During learning, stop before concurrent trials and identify the broken control. Injecting a fault or declaring an error schema does not authorize crashes, not even a 502 caused by that fault. A deliberately suppressed Billing reply in a recovery scenario is a different expectation, and belongs to `check.resilience`.

**Limits and diagnostics.** A named `input` does not generate extra cases. `cases` names independent inputs; `vary: { count, seed }` explicitly explores deterministic plain-data candidates, not schedules. Only `check.resilience({ faults: http.faults(net, { when }), ... })` discovers applicable HTTP disruptions; `when` may be omitted only on a route no other scenario uses (R5). Concrete faults may be reused on other checks. Do not multiply nested campaigns. Count reference work and fresh cases against `maxScenarios` and applied faults against `maxInjections`, in one budget (R2). Replays within the same case are submissions, not additional fresh cases. Four controls plus twenty pairs use twenty-four scenarios. Report the seed, actual disrupted target, attempt chronology, observed statuses, nearest serial difference, elapsed time and bounded redacted assertion evidence. Never persist full live results by default.

`passed` requires completion. A violation is `failed`, even if later truncated. Missing evidence, a required injection never reached or a budget exhausted without a violation is `incomplete`. Both non-passing verdicts reject with a report. Distinguish invalid setup, cancellation and cleanup errors separately. Example accounting: four controls plus 63 completed pairs, one interrupted and 36 not started is **67 passed, 0 failed, incomplete**, not success. Unknown future discovery is not a denominator. An explicit user callback is trusted executable code; Tinfra cannot infer its targets. Enforce §11 for known borrowed targets and generated actions; no permission boolean claiming to sandbox closures.

### D09 — Declare the resource once; let the engine execute it

A plain synchronous factory describes a service, job, container, database, external output or proxy. Keep `bind` concerned with names, graph, scope, startup bounds, source and client association. A specialized resource owns its native settings and advertises capabilities. Use a nested `container` block for applicable execution options instead of adding image, mount and engine flags to every technology's top level.

```ts
const db = postgres({
  database: 'shop',
  schema,
  migrate: ['./migrate'],
  container: {
    image: 'postgres:17',
    mounts: [
      { type: 'bind', source: './fixtures', target: '/fixtures', readOnly: true },
      { type: 'volume', target: '/scratch' },
    ],
    stopTimeoutMs: 5000,
  },
});

const withSeed = tinfra
  .use(docker())
  .bind('db', db, { isolate: 'test', keep: 'on-failure' })
  .bind('seed', ({ db }) =>
    job({
      command: ['./seed'],
      env: { DATABASE_URL: ref(db, 'url') },
    }),
  )
  .bind(
    'api',
    ({ db, seed }) =>
      service({
        command: ['./api'],
        listen: { env: 'PORT' },
        env: { DATABASE_URL: ref(db, 'url') },
        dependsOn: [seed],
        ready: { type: 'http', path: '/health' },
      }),
    { startupTimeoutMs: 60_000 },
  );
```

The seed job depends on the private database and runs once in **that scope**. A reference supplies both ordering and a value; use `template` for strings containing references, not interpolation of unresolved objects. `serviceWith` shares defaults, not instances. `job` ends successfully on exit zero. `service` remains alive and can supply logs. Accept `listen: { env: 'PORT' }`, `{ env: 'PORT', port: 8080 }` or `{ port: 8080 }` according to how the program takes its port. Preserve argv placeholders, `TINFRA_READY`, portless `started`, Unix sockets and private files. A port-valued `ref` can feed `listen.port`; a URL cannot.

`external({ url })` only borrows data. It does not infer a storage driver, probe the target, run initialization or transfer ownership. Check `fresh` vs `isolate`, `keep` without an eligible private copy and ownership violations statically where possible and always in planning. Sharing infrastructure in one run, retaining a failed copy for diagnosis and keeping data on disk are different. `fresh` cannot turn a shared data volume into isolation. No global `reuse: true` or implicit reuse across sessions. A reusable environment needs its own identity, compatibility and cleanup policy before support is claimed.

**Kit manifests.** The maintainer approved manifest version 2 for the same declarations as the code: `listen` on processes, `endpoints` on containers and `container.image` on specialized databases. Reject version 1 with migration instructions before a write or probe, even with execution consent. Do not reinterpret saved environment placeholders, or change the version of an unrelated manifest.

**Endpoint and client contract.** Preserve literal endpoint names and protocols at definition time. Resolution yields consumer-specific addresses, not synthetic empty strings. The protocol is a capability, not a guess from a URL scheme or a TCP health probe. TLS policy stays explicit. A single compatible `url` convention keeps existing primary-client tests stable; when absent, name the endpoint. Do not select by insertion order.

**Uniform endpoint metadata (approved 2026-12-31).** A provider describes a subset of its real output names with `endpoints`. Processes and borrowed resources use the same map as containers. A process takes its port from `listen`, argv or its own startup announcement, not a second port in that map. `external` exposes only the supplied strings and never probes or takes ownership. Recheck the factory's requirement on the replacement in `with`.

```ts
const endpoints = { url: { protocol: 'http' } } as const;
const api = service({
  command: ['./api'],
  listen: { env: 'PORT' },
  ready: { type: 'tcp' },
  endpoints,
});
const replacement = external({ url: 'http://127.0.0.1:8080' }, { endpoints });
```

```ts
const shop = container({
  image: 'shop:1.0',
  endpoints: {
    url: { protocol: 'http', port: 8080 },
    admin: { protocol: 'http', port: 8081 },
    inventory: { protocol: 'grpc', port: 50051 },
  },
  ready: { type: 'http', endpoint: 'url', path: '/health' },
});

const project = tinfra.use(docker()).bind('api', shop, {
  client: http.bind(orders),
  clients: {
    ops: http.bind(adminContract, { endpoint: 'admin' }),
    stock: grpc.bind(Inventory, {
      endpoint: 'inventory',
      security: { kind: 'insecure' },
    }),
    audit: http.bind(auditContract, { endpoint: 'url' }),
  },
});
```

`api.client.createOrder.call(input)` stays unchanged when `api.clients.ops.stats.call()` or `api.clients.stock.count.call({ sku: 'A-1' })` is added. Neither field is fabricated if not configured. Allow multiple factories per endpoint, but no duplicate aliases or resource outputs named `client` or `clients`. Client aliases never become environment variables or cross-worker outputs. Recheck requirements after `with`. Use compatible endpoint names as contextual completions and retain the selection in extracted factory types. The following illustrates the type relation, not a closed enum of technologies:

```ts
type Endpoints = Readonly<Record<string, { readonly protocol: string; readonly port: number }>>;
type Compatible<E extends Endpoints, P extends string> = {
  [K in keyof E]: E[K]['protocol'] extends P ? K : never;
}[keyof E] &
  string;
type NamedClients<Factories extends Record<string, (...args: never[]) => unknown>> = {
  readonly [K in keyof Factories]: Awaited<ReturnType<Factories[K]>>;
};
```

**Extension path.** A factory returning `container(...)` is sufficient for a new service. Use `defineContainerResource` and `checkResourceSpec` for reusable technology defaults, derived outputs and optional driver/isolation ports. Infer declared output keys from inspectable metadata rather than two inconsistent lists. Use `defineComponentResource` for a component entry, and `Provider`/`Lease` only for a different acquisition protocol. No resource constructor registers its own engine. A compatible `docker()`, `docker({ via: 'api' })` or `testcontainers()` value changes execution, not the test or definition. Conformance must demonstrate each advertised capability.

```ts
const nats = () =>
  container({
    image: 'nats:2.10-alpine',
    command: ['nats-server', '-m', '8222'],
    endpoints: {
      url: { protocol: 'nats', port: 4222 },
      monitor: { protocol: 'http', port: 8222 },
    },
    ready: { type: 'http', endpoint: 'monitor', path: '/healthz' },
  });
```

Host publication defaults to random loopback ports; internal consumers use a private engine route. Host networking is an explicit capability, incompatible with remapping. A bind requires an existing host source and unique absolute target. `readOnly` replaces magic suffixes. Anonymous volumes die with the container, not the source of a bind. Reject conflicting technology-managed settings (for example `database` and a contradictory `POSTGRES_DB`), duplicate targets, incompatible engines or invalid privilege flags rather than leaking secrets or weakening restrictions. Preserve `image` versus `build`, image-only pull policy, capability drop/add order and Compose ownership.

### D10 — A portable, isolated interception path

**Scope for 0.12, decided 2027-01-01.** Tinfra builds no bridge or tunnel. Processes and containers with `network: 'host'` reach every resource on loopback. A container on a bridged network that would receive a loopback address of another resource fails before it starts with `unreachable_address`. A prototype of private routes cost about 250 ms per scope and did not work on Docker Desktop. Where the text below asks for a bridge, this decision wins: the four topologies run with `network: 'host'` on each container that consumes another resource.

The route is **Checkout → scoped proxy → Billing** in every fixture. Resolve each hop for its actual consumer, including references in templates and derived connection strings. Never substitute arbitrary URL substrings. Architecture B's host can share immutable endpoint descriptions and session infrastructure. Test-local dependencies move owned dependents into that scope. Each worker owns its proxy controller and its own `http.faults(net)` activations; no live controller, client, authorization token or mutable routing state travels to an application.

| Checkout  | Billing   | Data route to prove with the same test                                                                       |
| --------- | --------- | ------------------------------------------------------------------------------------------------------------ |
| Process   | Process   | Local proxy to local listener                                                                                |
| Process   | Container | Local proxy to the mapped loopback endpoint of Billing                                                       |
| Container | Process   | Private engine bridge or tunnel to the scoped proxy, then the local listener                                 |
| Container | Container | Isolated data-plane route through the proxy to the correct Billing instance, never direct service DNS bypass |

A referenced container endpoint may use a private alias and its internal port only where the engine supplies that route. A process or test on the host needs its host mapping. The coordinator stays authenticated and loopback-only. A data bridge must not expose the control port, expand the raw upstream allowlist, silently enable host networking or bind all interfaces. Raw addresses, borrowed targets, TLS and credentials retain their restrictions. Unsupported connectivity fails before the affected workload starts. The [example server](../../../examples/go-checkout/go/main.go) binds loopback and initializes its own schema: use a genuinely container-reachable fixture/listener or isolated forwarding for container variants and a separate counting executable to verify migration invocation. Do not claim that rewriting `localhost` fixes a private bind.

**Release-blocking proof, not yet run:** run the exact D07–D08 lost-reply test below the checks heading, unchanged, for every row. Vary only the project definitions and engine configuration. No conditional test body, mock, skipped cell or weaker assertions. Observe the actual targeted 201, the client's 502, the intermediate single invoice and no order, and recovery with the same key and invoice. In every cell overlap two tests on separate workers with the same selector and independent routes, keys and private data, plus a clean control. Assert one disruption per activated route, no cross-talk or stale consumption, continued operation after cancelling one test and complete network cleanup. Record the engine, runner, actual routes and redacted evidence for every cell.

### D11 — Migrate the effective target, not every lifecycle hook

`migrate: ['./migrate']` is initialization of a **known new owned database**. It is not consent to mutate retained data. The coordinator chooses one preparation owner by effective target and lifetime. Keep the existing URL and driver environment variables, argv execution and cancellation. An explicit command is not proof of idempotence.

Built-in resources derive the lifetime of their data from storage. A new anonymous volume is disposable. A writable host bind is not evidence that the data is new. For storage Tinfra cannot inspect, the maintainer approved an author declaration on the component or adapter: `data: 'new'` promises a new disposable target on every acquisition and `data: 'retained'` means the data may outlive the acquisition. An absent declaration leaves unknown storage uncertain. This is not a binding override. It cannot grant ownership of a borrowed target or override known persistence.

| Target                                      | Invocation contract                                                                                                                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New shared disposable database              | Once after server readiness, before any dependent starts, including simultaneous first requests                                                                       |
| Isolated test or suite database             | Once on the fresh private template per binding/session; never also on the server's ordinary database or on each copy                                                  |
| Fresh instance                              | Once per newly created disposable database, not per container restart with reused data                                                                                |
| Persistent, reused or uncertain data        | Reject ordinary initialization. Require an explicit strategy and an external migrator that manages its own history and locks. No guarantee that it does so correctly. |
| Explicit introspection, including `--check` | Coordinate with startup; a new disposable target can be prepared once. Do not authorize a write to retained data merely by checking; refuse if migration is required. |
| Borrowed target                             | Never migrate automatically, including on introspection. Never adopt or drop it.                                                                                      |

`job()` is explicit work with its own dependency edges. Do not declare the same migration both as initialization and a job. Reject a detectable duplicate owner; do not compare arbitrary command strings to infer equivalence. Seeding after a copy exists belongs in a distinct job. A failed or interrupted command blocks dependents. Release owned partial work, preserve the original error and never automatically replay an ambiguous write. Across crashes, sessions or a restored volume, Tinfra cannot promise exactly-once effects. The environment and migrator, not a marker file or container identity alone, determine whether data is fresh.

P11 chooses `migrate: { command: ['atlas', 'migrate', 'apply'], history: 'migrator' }` for explicitly selected, persistent **owned** data. The migrator is responsible for history, locking and safe replay; Tinfra does not verify these properties. Reject the label `mode: 'versioned'` because it suggests otherwise. This does not authorize introspection-time writes on retained data or any automatic migration of a borrowed target.

### D12 — Readiness is an initial gate

```ts
const ready = {
  all: [
    { type: 'imageHealth' },
    { type: 'log', matches: /Server started successfully/ },
    { type: 'http', endpoint: 'url', path: '/ready' },
  ],
  timeoutMs: 30_000,
} as const;
const either = {
  any: [
    { type: 'http', path: '/ready' },
    { type: 'http', path: '/health' },
  ],
  timeoutMs: 10_000,
} as const;
```

Use discriminated objects, not a fluent predicate language. Validate the entire nonempty group before waiting. `all` retains log events for this start only and requires state probes to be true at the final evaluation. `any` accepts the first satisfied alternative, not the first transient failure. Neither permits an unknown endpoint, unsupported probe or missing image check to become success. Capture early current-instance logs, exclude prior runs, cancel unused observers and report a safe last failure. Keep HTTP, TCP, exec, started, socket and custom `probe(outputs, { signal })` where supported. Readiness is not ongoing monitoring; a planned outage during a test is not a new startup. Actual lease death remains terminal. Job completion still means exit zero.

### D13 — A single time convention and graceful release

All public durations are whole milliseconds, including adapter-facing options, limits, elapsed reports and existing key lifetimes. Rename `stopTimeout` in seconds to `stopTimeoutMs`, binding `timeoutMs` to `startupTimeoutMs`, elapsed `seconds` to `durationMs` and `ttlSeconds` to `ttlMs`. The existing remaining-lifetime result uses milliseconds, preserving no-expiry and missing-key distinctions; use native precision such as PX/PTTL where available. Do not reinterpret absolute RPC deadlines or native wire timestamps as durations. This is a unit change, not a redesign of data operations.

`startupTimeoutMs` covers acquisition, readiness and required preparation. `ready.timeoutMs` limits just the probe/group. The earlier deadline wins. On normal release, stop dependents first, request the configured graceful stop, wait for exit, force only if needed, then remove owned instances and disposable volumes. The overall cleanup budget is independent and still bounds work. For a seconds-only stop API the shared policy is `ms === 0 ? 0 : Math.ceil(ms / 1000)`; apply it once in the adapter. 0/500/1500/5000 ms map to 0/1/2/5 seconds. Expose effective precision in diagnostics; never silently truncate positive grace to zero. Do not use this rounding rule for unrelated durations. A killed host still relies on ownership-aware recovery, not a promise of graceful shutdown.

The current Docker CLI, Engine API and Testcontainers release paths remove with force. Merely configuring the creation-time timeout does not prove a stop handshake. Test with a child that records the actual stop signal and flushes before exit, another that ignores it, and an expired cleanup budget. Reconcile `container-host-options`, `container-options-conformance`, `keyvalue-client-keys-ttl-database` (units only), `protect-borrowed-targets` and ADR 0013 before implementation.

### D14 — The same question should have the same meaning

Use the bound `client`, not generated methods per table, a proxy namespace or a second `.table()` API. Preserve precise completion for literal names, composite keys, insert values, equality filters and results. The following signatures describe the promises **after** selecting a table or collection. `Stored` includes generated identity; `Input` need not. No repository objects, relation traversal, change tracking or generated update/delete helpers.

| Operation              | Return                         | Contract                                                                                                                                                                |
| ---------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get(name, id)`        | `Promise<Stored \| undefined>` | Exact primary key (scalar or complete named object) or exact document identity, never an arbitrary predicate                                                            |
| `first(name, filter?)` | `Promise<Stored \| undefined>` | Least match in ascending complete primary-key or `_id` order, not creation time                                                                                         |
| `one(name, filter?)`   | `Promise<Stored>`              | Exactly one, otherwise a distinct absence or multiplicity error; two matches suffice to refute uniqueness                                                               |
| `find(name, filter?)`  | `Promise<readonly Stored[]>`   | All matches in that same order where available; without a stable key promise no order                                                                                   |
| `count(name, filter?)` | `Promise<number>`              | Count all matches, not a client-side sample                                                                                                                             |
| `insert(name, input)`  | `Promise<Stored>`              | Validate and return the stored value including defaults and generated identity. Refuse, before writing, a schema that changes its own output when it validates it again |

Omitting a filter means the whole table or collection. Never approximate `one` by `first`, or read twice to prove cardinality. A keyless SQL table remains selectable for `one`, `find` and `count`, not `get` or `first`. Keep generated/default/nullability rules, parameterized equality, checked rows, portable constraints and driver-specific recovery of inserted rows without `RETURNING`.

```ts
const seeded = await db.client.insert('invoices', {
  idempotency_key: 'seeded',
  total_cents: 2500,
});
assert.deepEqual(await db.client.get('invoices', seeded.id), seeded);
const membership = await accounts.client.get('memberships', { team: 3, user_id: 7 });

const collections = { users: z.object({ name: z.string(), age: z.number() }) };
const profiles = mongo({ database: 'app', collections });
// In a test receiving the bound profiles resource:
const ana = await usersDb.client.insert('users', { name: 'Ana', age: 31 });
assert.deepEqual(await usersDb.client.get('users', ana._id), ana);
const first = await usersDb.client.first('users', { name: 'Ana' });
const only = await usersDb.client.one('users', { name: 'Ana', age: 31 });
```

`insert` and `get` type the name together with its row or key, so a name typed as a union cannot take the row of another table. A document schema validates twice before a write: the first output is what is stored, and validating it again has to give the same value. Reads validate once.

In this example bind `profiles` as `usersDb`. With `collections`, names form a closed set. Infer inputs and validated outputs with Standard Schema. Suggest top-level, comparable fields only, preserving nullability. Reject operators, dotted paths and undeclared collections at runtime. TypeScript's structural typing does not make wider variables exact, and Standard Schema does not expose a universal field catalog. Do not promise arbitrary runtime schema reflection. Without the map, allow plain dynamic documents, still subject to the same safety checks.

The driver supplies exact identity separately from validation of the payload: stripping unknown fields must not lose `_id`. A MongoDB-generated `ObjectId` stays distinct from a string of the same hexadecimal characters. Never search both with `$in`. Document capabilities without that identity or deterministic order cannot advertise the corresponding operation. Keep SDK-specific identity code in the adapter and the handle local to the consumer.

All three families are values implementing ports. Put driver extension contracts and conformance suites with adapters, not in the root ([inventory](public-inventory.md)). Preserve `defineRelationalDriver`, `defineKeyValueDriver` and the document driver port, not a universal driver DSL. The client owns common validation; the runtime owns lazy acquisition, cancellation and scoped release through Effect with Promise boundaries. Expose optional operations only for proven capabilities, also guard dynamic calls, and prove each advertised capability across implementations. Never inherit implicit clients through a borrowed override.

### D15 — Parameterized SQL without an ORM

The optional SQL capability works without a generated catalog. A catalog enables typed table helpers; a **result validator** describes selected rows, including joins, independently. Return a readonly string-keyed object only for a driver mode that guarantees named object rows and checks the boundary. Otherwise use `unknown` even if a particular query looks predictable. Erasing the capability evidence must not strengthen the result.

```ts
import type { StandardSchemaV1 } from '@standard-schema/spec';

type NamedRow = Readonly<Record<string, unknown>>;
type SqlValue = string | number | boolean | Date | Uint8Array | null;
type SqlTag<Out> = (text: TemplateStringsArray, ...values: readonly SqlValue[]) => Promise<Out>;
interface SqlOne<Raw> extends SqlTag<Raw> {
  <S extends StandardSchemaV1>(schema: S): SqlTag<StandardSchemaV1.InferOutput<S>>;
}
interface Sql<Raw = unknown> extends SqlTag<readonly Raw[]> {
  <S extends StandardSchemaV1>(schema: S): SqlTag<readonly StandardSchemaV1.InferOutput<S>[]>;
  readonly one: SqlOne<Raw>;
}
```

`Sql<NamedRow>` and `Sql` are projections of driver evidence, not a caller-chosen result generic. The scalar parameter list illustrates the portable path, not interpolated identifiers or arbitrary objects. Use native dialect binding, not string replacement. The following four forms share one connection and the same cancellation, isolation and error handling as the resource client.

```ts
const { sql } = db.client;
const Invoice = z.object({ id: z.number(), total_cents: z.number() });

const rawRows = await sql`SELECT id FROM invoices`; // readonly NamedRow[] in named mode
const rawRow = await sql.one`SELECT id FROM invoices`; // NamedRow in named mode
const value = rawRow['id']; // unknown, narrow before use
const rows = await sql(Invoice)`SELECT id, total_cents FROM invoices`;
const row = await sql.one(Invoice)`
  SELECT id, total_cents FROM invoices WHERE idempotency_key = ${key}
`;
assert.equal(row.total_cents, 4200);
```

Standard Schema may transform asynchronously. Validate all returned rows, use the inferred output and fail with a safe field location, never a partial array. `sql.one` counts **returned** rows first. A command affecting one row without returning it produces `[]` for the ordinary tag and a cardinality failure for `one`; a caller's `LIMIT 1` hides duplicates. Never rewrite, replay, promise rollback or infer read-only safety from the SQL text. Parameterization prevents values becoming syntax, not intentional writes. Restrict managed SQL to owned targets. Retain scoped native values for driver-specific features; do not require a separate `pg.Pool` for ordinary queries.

**Generation.** Preserve `tinfra introspect db`, `tinfra introspect db --check` and SDK parity. Emit a single deterministic `.tinfra/db/schema.ts` value by default, supporting `Row<typeof schema.users>` and `Insert<typeof schema.users>`. Explicit introspection may prepare an eligible database under D11; static generation must not. Report table and field drift, not data. Retain exact string representations for `bigint`/`numeric`/`decimal` where the driver returns them. As with D05, loading configuration to introspect or regenerate must not require its own output. A checked-in independent schema such as [the Go fixture](../../../examples/go-checkout/schema.ts) is not that cycle. Prove missing, stale and custom-root behavior before selecting a public binding mechanism; P10 remains a separate unapproved contract spelling.

### D16 — Prove all persisted effects, not only the expected key

**One independent test.** On an empty, test-isolated database perform the [lost-reply sequence](../../../examples/go-checkout/retry.test.ts) with a single targeted `during` activation. Here `input` contains the same `idempotency-key` header and body as the initial purchase. Assert the observed upstream 201 as well as the downstream 502. Do not silently run a healthy campaign in this initially empty fixture. Here `lost` omits `when`, because this test alone uses its network and activates it once.

```ts
const key = 'lost-reply-checkout';
const input = { headers: { 'idempotency-key': key }, body: { totalCents: 4200 } };
const create = () => checkout.client.createOrder.result(input, { signal });
const initial = await lost.during(create);
assert.equal(initial.expectStatus(502).data.error, 'billing unavailable');
const invoice = await db.client.one('invoices');
assert.deepEqual(invoice, invoiceFor(key, invoice.id));
assert.equal(await db.client.count('orders'), 0);

const recovered = (await create()).expectStatus(201).data;
assert.equal(recovered.invoiceId, invoice.id);
assert.deepEqual((await create()).expectStatus(201).data, recovered);
const conflict = await checkout.client.createOrder.result(
  { ...input, body: { totalCents: 4201 } },
  { signal },
);
conflict.expectStatus(409);
assert.deepEqual(await db.client.one('invoices'), invoice);
assert.deepEqual(await db.client.one('orders'), {
  ...invoiceFor(key, recovered.orderId),
  invoice_id: invoice.id,
});
```

**Several cases inside a check.** `isolate: 'test'` gives one copy per runner test, not per control, injection, serial order or pair. D07–D08 use `given: snapshot` once for each case. Read both entire tables before any action, preserve every pre-existing row by identity and value, and compare **all** additions to the same baseline on every attempt. A retry is not a new baseline. A healthy control can leave its invoice and order; neither can be changed or counted as new. Do not filter by the expected key or inner-join the two tables. A second invoice with a different key is possible despite the fixture's unique key constraint.

This comparison describes the small, append-only Go fixture at settled boundaries, not a transaction log or proof of transient writes. Require a quiescent, exclusive writer group per case; independent reads are not an atomic snapshot. If cases or background writers overlap, give each group genuinely separate storage and route its services and readers to that storage, or split it into isolated tests. Without attribution, do not report success. No implicit `TRUNCATE`, reset, new scope option or cleanup of someone else's data.

### D17 — String stores and one cancellable message stream

Keep `get`, `set`, `delete`, `exists`, `count`, bounded `keys`, `ttl`, logical `database(n)` and supported Pub/Sub commands. D13 applies to expiration. `ttl` in milliseconds distinguishes a missing key (`undefined`) from no expiry (`null`). `keys` fails on truncation unless explicitly partial. Logical database selection is scoped to the returned key client; Redis channels are not partitioned by database. Use unique channel names or distinct instances. Do not deduplicate overlapping channel and pattern deliveries.

```ts
type Delivery<M> = { readonly channel: string; readonly message: M };
interface Inbox<M> extends AsyncIterable<Delivery<M>>, AsyncDisposable {
  receive(options: {
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }): Promise<Delivery<M>>;
}
interface PubSub {
  publish(channel: string, message: string): Promise<number>;
  channels(pattern?: string): Promise<readonly string[]>;
  subscribe(channels: readonly string[]): Promise<Inbox<string>>;
  subscribe<S extends StandardSchemaV1>(
    channels: readonly string[],
    options: { readonly json: S },
  ): Promise<Inbox<StandardSchemaV1.InferOutput<S>>>;
}
```

```ts
const channel = `orders.created:${crypto.randomUUID()}`;
const Created = z.object({ orderId: z.number() });
await using events = await cache.client.subscribe([channel], { json: Created });
await cache.client.publish(channel, JSON.stringify({ orderId: 7 }));
const { message } = await events.receive({ timeoutMs: 1000, signal });
assert.equal(message.orderId, 7);
```

Wait for the store's confirmation before resolving `subscribe`. A scoped subscriber has a separate connection where required. `receive` reads the next queued delivery; subsequent `for await` continues at the next entry, exclusively until exit. A competing read fails immediately, including from the loop body. `break`, disposal or a terminal failure closes once. Keep the 10 000 message limit; neither overflow nor a disconnect may masquerade as success. Delivery remains at most once per server delivery, not durable replay.

A timeout expires only the wait for arrival, not validation. A pre-aborted or winning explicit signal rejects with its reason and leaves the head available, even during asynchronous validation. Never detach the reader by merely racing `next()` with a timer. Remove pending waiters, listeners and deadlines; serialize the commit of a successful delivery against cancellation. The next reader must see the same undelivered head, never a later entry first. Once handed off there is no replay. Test termination still releases the whole subscription. Optional `json` parses then validates with Standard Schema in both modes. A winning decode failure is terminal: report a safe issue and close, not a skipped message.

### D18 — A managed browser, not a second browser framework

The goal is to connect a real UI action to its HTTP contract, controlled dependencies and persisted effects. Retain the standalone disposable browser/page path and the small driver port. Do not copy SDK-specific selectors, debugging, emulation, frames, auth storage or assertions into Tinfra. The following is **target syntax**, subject to D01/P01, not the current release.

```ts
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { playwright } from 'tinfra/engines';
import { web } from 'tinfra/protocols';

const site = service({
  command: ['npm', 'run', 'dev'],
  listen: { port: 3100 },
  ready: { type: 'http', path: '/', timeoutMs: 60_000 },
});
const basic = tinfra.bind('site', site, { client: web.bind(playwright()) });
const modeled = tinfra.bind('site', site, {
  source: { kind: 'web', path: 'web-contract.json' },
  client: web.bind(playwright()),
});
```

Without a source, `const page = await site.client.open()` opens the root. Use `page.locate({ by: 'role', role: 'button', name: 'Greet' })`, `page.requests` or `page.native.getByLabel('Your name')` (Playwright). A Puppeteer selection yields its **own** `Page`, e.g. `page.native.locator('::-p-aria(Greet)')`. Portable code need not import either SDK. Preserve the native type through `WebDriver<Native>`, extractable factories and overrides; a widened or unknown driver cannot manufacture it. Do not fetch a browser or evaluate its SDK on import or composition. Retain the installed built-in and authorized launch-time provisioning rules, independent of this type change.

Use one lazily acquired process per worker and compatible configuration by default, one client per test and one new isolated context per `open`. Repeated `open` calls intentionally represent independent users. Use the SDK to open a second tab in the same context when appropriate; it follows the browser's real storage semantics. Never reuse authentication across tests implicitly. Closing a page's owned scope closes its context, not another test's browser. Preserve `await using`, abort propagation, cleanup after failure and native cancellation limits. A foreign handle does not transfer ownership of a user's browser.

In architecture B the host shares graph descriptions and run-scoped infrastructure, not browser handles, credentials, capture buffers or controllers. The worker resolves the browser-facing endpoint before navigation (D09–D10), owns clients and instrumentation and releases them before their dependencies. Support primary and named compatible clients; do not assume the browser can resolve container-only DNS. `web.bind(driver)` must suffice for the supported common case. The live observation tool and configured test client must not require duplicate driver, project root or model identity declarations.

### D19 — Navigate deliberately; expose only justified controls

- `open()` or `open(pageId, params?)`: new context and tab, navigate once. No model is necessary for the root or manual interaction.
- `goto(pageId, params?)`: navigate the existing tab, preserving its session. Retain ordinary relative navigation on the manual surface, distinct from modeled page IDs.
- `at(pageId, params?)`: recognize the current or incoming destination in the same tab, including SPA changes, without another navigation. Wait for the expected origin and declared route, parameters and any distinguishing identity marker. Reject an unprovable identity. Do not silently act through a stale model after another navigation.

```ts
const login = await site.client.open('login');
await login.ui.email.fill('ana@example.test');
await login.ui.submit.click();
const dashboard = await login.at('dashboard');
const profile = await dashboard.goto('user', { id: '42' });
await profile.ui.heading.waitFor({ text: 'Ana', timeoutMs: 2000 });
```

The [Next.js contract](../../../examples/next-ssr/web-contract.json) identifies `name` only by a label. The [component](../../../examples/next-ssr/app/greeting.tsx) currently uses an input, but the label alone is insufficient. A proposed element declaration adds `control: 'textInput'` alongside `locator: { by: 'label', label: 'Your name' }`, not as a new selector kind. Preserve role/name, label, exact test ID and text preference. Do not guess CSS paths, positions, action outcomes or permanent editability.

```ts
type WebWait = {
  readonly text?: string;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
};
type ControlView<E> = {
  text(): Promise<string>;
  waitFor(options?: WebWait): Promise<void>;
} & (E extends { readonly control: 'textInput' } ? { fill(value: string): Promise<void> } : {}) &
  (E extends { readonly locator: { readonly by: 'role'; readonly role: 'button' } }
    ? { click(): Promise<void> }
    : {});
type WebShape = Readonly<
  Record<
    string,
    {
      readonly elements: Readonly<Record<string, object>>;
      readonly route?: { readonly parameters: readonly string[] };
    }
  >
>;
type WebArgs<P> = P extends {
  readonly route: { readonly parameters: readonly [string, ...string[]] };
}
  ? [params: { readonly [K in P['route']['parameters'][number]]: string }]
  : [];
type Nav<M extends WebShape, P = keyof M & string> = P extends keyof M & string
  ? [page: P, ...params: WebArgs<M[P]>]
  : never;
type Navigate<M extends WebShape, N> = <P extends keyof M & string>(
  ...args: Nav<M> & [page: P, ...unknown[]]
) => Promise<ModelView<M, P, N>>;
interface SiteClient<M extends WebShape, N> {
  open(): Promise<BrowserObserver & { readonly native: N }>;
  open<P extends keyof M & string>(
    ...args: Nav<M> & [page: P, ...unknown[]]
  ): Promise<ModelView<M, P, N>>;
}
type ModelView<M extends WebShape, P extends keyof M & string, N> = BrowserObserver & {
  readonly native: N;
  readonly ui: { readonly [K in keyof M[P]['elements']]: ControlView<M[P]['elements'][K]> };
  goto: Navigate<M, N>;
  at: Navigate<M, N>;
};
```

These are focused projections of the modeled operations, not a closed list of HTML controls or a replacement for the manual page port. A supported observation can establish a structural capability with provenance; a bare label, ID or name cannot. Runtime resolution still checks uniqueness and actionability. Disabled until hydration is not the same as non-editable by design. Replacing the input with a button must fail safely.

```ts
const home = await site.client.open('home');
await home.ui.name.fill('Ada'); // With the explicit or verified text-input fact.
await home.ui.greet.click();
await home.ui.greeting.waitFor({ text: 'Hello, Ada!', timeoutMs: 2000 });
```

A simple wait samples the current locator until the actual text matches. Use `check.eventually` for compound state (UI and database), not for another click. Keep one effective deadline and cancellation boundary; do not nest a long SDK wait inside each sample. Preserve native assertion APIs.

**Model generation.** Distinguish declared routes, static facts and bounded live observations. Prefer stable semantic IDs and explicit declarations over opaque suffixes. Reject collisions rather than guessing, never auto-heal or infer expected values. Preserve the offline, non-mutating `generate --check`, preflight integrity checks and explicit consent before live discovery or provisioning. Match the effective project/output root on clean generation and regeneration. Historical observations remain historical. Version the current `tinfra-web-model-2` format when its shape changes, updating the `web.ts`, `web.json`, registry, discovery evidence and manifest producers and both loaders together. Reconcile runtime and generated control metadata; no generated-file imports in tests.

### D20 — One action, independently typed observed results

`page.observe` accepts an executable descriptor like `orders.createOrder` from D05, not a call to `.result()`. It consumes real browser traffic, never an SDK resubmission. Use the same operation description for manual and generated contracts. The observed result shares the **validated branches** and `expectStatus` narrowing, not a Fetch `Response` or duplicated raw body.

```ts
type ObservedSource<S extends number> =
  | { readonly source: 'network'; readonly networkStatus: S }
  | { readonly source: 'cache' | 'service-worker'; readonly networkStatus: undefined }
  | (200 extends S ? { readonly source: 'revalidated'; readonly networkStatus: 304 } : never);
type BrowserMetadata = { readonly status: number } & (
  | ObservedSource<number>
  | { readonly source: 'unknown'; readonly networkStatus: undefined }
);
type WebOperation = {
  readonly method: string;
  readonly path: string;
  readonly responses: Readonly<Record<number, StandardSchemaV1 | undefined>>;
};
type ObservationRequest<B> = [B] extends [StandardSchemaV1]
  ? { readonly body: StandardSchemaV1.InferOutput<B> }
  : {};
type StatusCode<K> = K extends number ? K : K extends `${infer S extends number}` ? S : never;
type WebBranch<K, V, B> = {
  readonly status: StatusCode<K>;
  readonly ok: `${StatusCode<K>}` extends `2${string}` ? true : false;
  readonly data: V extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<V> : undefined;
  readonly request: ObservationRequest<B>;
} & ObservedSource<StatusCode<K>>;
type WebResult<O extends WebOperation, B = undefined> = Assertable<
  {
    [K in keyof O['responses']]: WebBranch<K, O['responses'][K], B>;
  }[keyof O['responses']]
>;
type BrowserAction = () => void | Promise<void>;
type ObserveOptions = RequestOptions & {
  readonly match?: {
    readonly origin?: string;
    readonly headers?: Readonly<Record<string, string>>;
  };
};
interface BrowserObserver {
  observe<O extends WebOperation>(
    operation: O,
    action: BrowserAction,
    options: ObserveOptions & { readonly capture: 'metadata' },
  ): Promise<BrowserMetadata>;
  observe<O extends WebOperation, B extends StandardSchemaV1>(
    operation: O,
    action: BrowserAction,
    options: ObserveOptions & {
      readonly request: { readonly body: B };
      readonly capture?: never;
    },
  ): Promise<WebResult<O, B>>;
  observe<O extends WebOperation>(
    operation: O,
    action: BrowserAction,
    options?: ObserveOptions & {
      readonly request?: never;
      readonly capture?: never;
    },
  ): Promise<WebResult<O>>;
  observe<const G extends Readonly<Record<string, WebOperation>>>(
    operations: keyof G extends never ? never : G,
    action: BrowserAction,
    options?: RequestOptions,
  ): Promise<{ readonly [K in keyof G]: WebResult<G[K]> }>;
}
```

The signature sketch uses `StandardSchemaV1` from D15 and `Assertable` and `RequestOptions` from D05. Share the actual HTTP branch decoder rather than maintaining a second status model. Keep the concrete selector surface and final declaration owners under review (Q03 and the phase's API report). No unconstrained result generic. Explicit wire schemas are for actual transmitted values, not an inverse of a client's input transforms.

A request qualifies on the page's own origin unless `match.origin` names another; nested calls cover two origins in one action. A map takes neither `match` nor `capture`. Cancellation is `options.signal` or closing the page, with no ambient test or check signal. Bodies read are bounded by the bytes a worker reserves; `capture: 'metadata'` reads none and reserves none.

```ts
const result = await page.observe(orders.createOrder, () => page.ui.pay.click(), {
  request: { body: orders.createOrder.input.body }, // This fixture sends the same JSON shape.
  timeoutMs: 2500,
  signal,
});
assert.equal(result.request.body.totalCents, 4200);
const accepted = result.expectStatus(201);
assert.equal(accepted.source, 'network');
assert.equal(accepted.networkStatus, 201);
const receipt = await page.at('order', { id: String(accepted.data.orderId) });
```

In a separate checkout with three operations, the callback is shared. No matching by result order, no array whose element type collapses unrelated replies.

```ts
const results = await page.observe(
  { order: orders.createOrder, cart: cart.clear, payment: payments.authorize },
  () => page.ui.pay.click(),
  { signal },
);
const order = results.order.expectStatus(201).data;
results.cart.expectStatus(204);
assert.equal(results.payment.expectStatus(200).data.accepted, true);
```

**Window.** Reject incompatible sources, empty maps, known overlapping selectors or competing observers before an action. Arm before calling it once. Filter by owner, native request start, browser-facing origin, method and contract path, then explicit observed criteria. Correlate by the adapter's page/target, frame, native ID and redirect hop, not log append time. Exclude old requests even when their response arrives later. Seal after both action completion and terminal evidence for all slots, before asynchronous validation. Timeout, abort, action failure, competing candidates and missing slots reject without partial success. Unsubscribe and release; never click again. The window does not prove causation or that no later duplicates exist.

**Decoding.** Validate declared status, empty bodies, media type, complete JSON, numeric safety and Standard Schema output, including asynchronous transforms. Headers, repeated query values and path segments must retain their wire meaning; request assertions compare observed values with explicit expectations, not merely a valid schema. Do not guess an ID from a successful status. With `{ capture: 'metadata' }` never read bodies or expose `data`. Full observation is unavailable if the required direction or completeness cannot be proved. No automatic downgrade.

### D21 — Attribute each hop and report what the browser saw

| `source`         | `status` and `expectStatus`           | `networkStatus`                 | What this proves                                                           |
| ---------------- | ------------------------------------- | ------------------------------- | -------------------------------------------------------------------------- |
| `network`        | Effective response                    | Same directly observed status   | Network exchange for that page hop, not an application commit              |
| `cache`          | Cached representation                 | `undefined`                     | No fresh response for that hit                                             |
| `revalidated`    | Effective representation, e.g. 200    | `304` for a proven revalidation | Validation traffic, not a newly returned 200 body                          |
| `service-worker` | Worker-provided response              | `undefined` for the page hop    | A worker supplied it; an upstream fetch needs separate evidence            |
| `unknown`        | Known effective status, metadata only | `undefined`                     | Insufficient evidence to classify; no typed payload or fallback to network |

`networkStatus` is not a proxy's guess or an invented zero. Bind classification to the matched hop, including delayed extra status evidence; lack of a cache/worker flag is not positive proof. Validate against the effective status only when the representation is complete. A browser-blocked response, failed connection or absent response is not a page result, even if a proxy saw 200. Redirection is a sequence of exchanges, not permission to validate the final body against the initiating operation. Neither worker nor cache evidence proves a fresh server write.

**Preferred strategy:** passive network events and bounded access to existing content inside a capable Chromium adapter, scoped per target before the action. Keep CDP handles, identifiers and protocol sequencing out of the public interface and core. Do not use any SDK fallback that re-fetches, patch fetch/XHR, disable caches, turn off workers or require `X-Request-Id`. Maintain the current unsupported capability until the canonical collection bound is proved. Missing features must be detected per underlying engine, transport and direction, not inferred from the library name.

`network()` is not a prerequisite. It controls declared routes and `http.faults(net)` independently. Existing authorized HTTP routes can supplement capture only when a complete one-to-one match is proved. A private context lane helps but does not disambiguate its tabs. A socket association is not identity across reuse, reconnection or HTTP/2 multiplexing. No order/time heuristic, silent proxy installation, additional tracing header, credential forwarding, TLS interception or trust change. A CONNECT tunnel carries TLS, not decoded HTTP evidence. Respect D10 and §11 on borrowed targets.

```ts
// Illustrative UI over the D07 checkout flow, not an existing checkout frontend.
// `lost` omits `when`: only this test uses its network.
const first = await lost.during(() =>
  page.observe(orders.createOrder, () => page.ui.pay.click(), { signal }),
);
assert.equal(first.source, 'network');
first.expectStatus(502);
const invoice = await db.client.one('invoices');
assert.equal(await db.client.count('orders'), 0);
const retry = await page.observe(orders.createOrder, () => page.ui.retry.click(), { signal });
assert.equal(retry.source, 'network');
assert.equal(retry.expectStatus(201).data.invoiceId, invoice.id);
assert.deepEqual(await db.client.one('invoices'), invoice);
assert.equal((await db.client.one('orders')).invoice_id, invoice.id);
```

Use the initially empty, isolated test fixture in D16. Separately require evidence of the upstream Billing 201 actually suppressed and the same intent on retry. The browser sees Checkout, not the server's own Billing request. For `check.resilience` use the D16 per-case baseline, observe before retry and never treat an observer deadline as a transport verdict. For `check.concurrency`, keep separate session identities, comparable conditions and the crash guard. A result map needs an explicit business projection; the framework does not infer a single status from it.

### D22 — Bound collection, not just the saved report

| Boundary                 | Required proof before advertising support                                                                                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Per body, per direction  | Bound actual bytes, including decompression. No validation of a prefix, a missing body as empty, or an unfinished stream.                                                                                                                                                      |
| Retained evidence        | Reserve body bytes before the action across **all** concurrent windows, tests, pages and maps in one worker, and release them on every outcome. The reserved bytes are the bound; tracked events are limited too.                                                              |
| Transient capture memory | Bodies are limited while the browser collects them. Temporary SDK, protocol and decoder memory is measured and documented, not capped, and the reservation does not count process memory.                                                                                      |
| Time and work            | Bound waits. No count of active captures is limited: metadata reads no body and reserves none. The earliest applicable signal or deadline wins. Stop collection and release on every outcome; cancellation neither suppresses the application's request nor disproves a write. |

The PoC's 64 KiB, four captures, 512 KiB, 128 events and 2500 ms are **experimental settings**, not approved defaults or proof of a worker-wide memory ceiling. Validate a worker first, including realistic concurrency, multiple drivers, simultaneous large chunks, memory pressure and repeated release. No fleet-wide pool, new broker, distributed counters or assumed global default. Require measured need and review before any cross-worker coordination.

Keep temporary, explicitly requested assertion data separate from default reports. Prefer operation IDs, route templates, source, statuses, elapsed time, dropped counts and safe issue locations. Never persist raw request/response data, credentials, query values, uncontrolled exception messages or session state by default. Allow opt-in `screenshot: 'on-failure'` and `trace: 'retain-on-failure'` where supported. Trace capture starts before the action; retain permitted evidence only for the owning failed test, with access, size, expiry and cleanup policies. Do not assume SDK traces contain identical facts or are sanitized by HTTP log redaction. Reject unsupported concurrent capture rather than mixing sessions.

#### Independent experiments — measured, not acceptance

No lab code, private profiles, certificate material or reports are part of this PR. Figures below describe the original controlled runs, not guarantees, production limits, or results of implementing this proposal. Node 26.15.0, TypeScript 6.0.3, local Tinfra build labeled 0.10.0, Playwright Core 1.58.2 / Chrome 145.0.7632.6 and Puppeteer Core 26.0.0 (BiDi) / Chrome 158.0.8127.91. Both used Chromium on Linux, not two browser families.

**PoC 1 — capture strategies and typed groups.** Six combinations (two drivers × native SDK, managed HTTP relay or in-page fetch/XHR hooks) ran 38 scenarios each, plus 36 controls per driver: 300 functional cases, 416 origin requests. Each run saw the expected 52 requests, including intentional duplicates, with no extra sends observed or application-result differences. One real click produced order, cart and payment; responses completed cart 204, payment 200, order 201. Six exact type comparisons and seven negative uses covered independent branches and transformed output. Ambiguity, overlapping listeners, missing slots, invalid payloads and statuses, pre-abort, in-flight cancellation, timeouts, excess bytes and early EOF all had negative controls. An aborted wait still allowed a real response.

| Capture            | Playwright peak RSS increase (MiB) | Puppeteer peak RSS increase (MiB) |
| ------------------ | ---------------------------------: | --------------------------------: |
| Control            |                               20.9 |                              21.5 |
| Native SDK         |                               51.0 |                              72.2 |
| Managed HTTP proxy |                               30.7 |                              29.9 |
| In-page hooks      |                               30.0 |                              32.3 |

These are medians of three fresh processes for an 8 MiB response consumed as text, 64 KiB retention cutoff, sampled aggregate RSS of the Node client plus browser tree, excluding the server. RSS can double-count shared pages or miss short peaks. Across 96 principal measurements (text and 1/8/16 MiB streaming), native APIs could materialize the full body before rejection. The relay limited the copy per direction, not all transient memory; eight retained 64 KiB bodies already total 512 KiB. Hooks missed saved fetch references and worker requests, lost intermediate redirects and could duplicate buffering. The proxy missed browser cache hits. On forced Chrome 145, Puppeteer native recovered just 2/8 and 3/8 simultaneous bodies in two trials although the app received eight. Its pinned Chrome 158 recovered 8/8. Keep that failure as evidence against assuming portability.

**PoC 2 — attribution without application IDs.** Three runs per driver, 564 origin requests, 204 parity comparisons against uninstrumented controls and 48/48 correctly attributed concurrent pairs via per-page Chromium events. No correlation headers were inserted. In six trials per scenario, a private relay per context separated identical requests across contexts but not two tabs within one context. Distinct complete request bodies could disambiguate; previously learned socket associations worked 6/6 while valid and 0/6 after rotation. HTTP/2 used two streams on one connection. Two interchangeable candidates on the same page remained ambiguous. With default proxy settings, Playwright routed loopback and Puppeteer bypassed it; explicit local routing worked on both. The existing network path could change the upstream Host. An experimental client factory using real `bind`, dynamic `service`, `ref` and a separate `network` hop exercised one action and one backend call per engine; both clients closed. This was not a distributed architecture B validation.

Both adapters observed HTTP/1.1, locally trusted HTTPS and HTTP/2, finite chunked JSON, small gzip and Brotli. A 556-byte gzip expanded to 524298 bytes; the lab rejected it before requesting a body. Four of eight simultaneous captures were admitted under a shared test-window budget while all application requests completed. CORS denied a real 200 after preflight, cache hits made no origin request, 304 surfaced as 200, and synthetic and forwarded worker responses were distinguishable from ordinary network evidence. A valid JSON prefix on a cut response, SSE, a deadline, oversize requests and lost events did not yield typed success. A synthetic marker in cookie, authorization, query and JSON did not appear in the 15 saved outputs. The prototypes predate the final `source` and `networkStatus` API: they did not prove strict transient bounds, durable privacy across all diagnostics, stable CDP/BiDi coexistence, cross-origin frame targets, Firefox or WebKit support.

**Independent replay caveat.** During a later clean-environment reproduction of PoC 1, Chrome 145 also reported `net::ERR_ABORTED` on some streamed responses at the 64 KiB boundary even though the page received the bytes. The SDK and proxy-assisted observations rejected those incomplete exchanges. Keep the discrepant results separate from the original measurements; investigate timing and engine/version sensitivity before claiming conformance. Never turn a network failure into a valid response just to match the DOM.

### D23 — Discover and generate without a bootstrap cycle

**P10 is resolved.** The configuration describes what to compile. A consumer imports what was compiled. That dependency never runs backwards, including through an adapter, transformer or helper. A manual project needs no generation. A generated project needs neither a second registry maintained by the author nor an import from the output in `tinfra.config.ts`, even for types.

#### From evidence to a contract

Keep [§§6.1–6.4](../../../docs/specification/TINFRA-SPECIFICATION.md#6-declaration-contract-compilation-and-linking) and [ADR 0005](../../../docs/decisions/0005-extensible-compiler.md): import into a protocol-specific portable representation, transform explicitly, validate again, plan owned artifacts, then check or write. A factory with local callbacks is not serializable just because its TypeScript shape is known. A transformation preserves provenance, validates IDs, references and wire constraints and fails on conflicts; never silently relax validation, mutate upstream documents or rename an operation on collision.

| Authoritative input | Intended project declaration and limits                                                                                                                                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenAPI             | `source: { kind: 'openapi', files: ['contracts/orders.yaml', 'contracts/refunds.yaml'], roots: ['contracts'] }`. Resolve paths from the owning configuration. Merge disjoint operations, qualify shared schemas by document and reject collisions. Preserve explicit limits and diagnostics for intentionally ignored fields.          |
| TypeSpec            | `source: { kind: 'typespec', entry: 'main.tsp' }`. One entry per binding, which may import other modules. Expose the actual input format, reuse the in-memory OpenAPI 3.1 importer. Use trusted, locally resolved tools, not downloads. Keep the supported single, unversioned service limit until extended and tested.                |
| Protobuf            | `source: { kind: 'protobuf', descriptor: 'proto/service.binpb' }`. Consume a complete `FileDescriptorSet`. Regenerate it with the project's pinned tool before checking upstream `.proto` drift; the same descriptor bytes cannot reveal an unbuilt source change.                                                                     |
| Framework source    | `source: { kind: 'express', root: '.', entry: 'server.ts', operations: [{ id: 'list', method: 'GET', path: '/items' }] }`. Use one selection vocabulary across Express, Fastify, Gin and Fiber. Keep each adapter's actual static evidence limits. Omitting the list is safe only when the adapter can prove an unambiguous selection. |

Always show the method. Expand any provable selection into concrete IDs, methods and paths before analysis. Replacing the legacy optional method and implicit POST, accepting omitted lists or extending an adapter's supported subset requires reconciliation with [ADR 0006](../../../docs/decisions/0006-http-methods-and-parameters.md), ADR 0007 and [source discovery](../../specs/source-discovery/spec.md) before cutover. A candidate with an unproven response is not a typed operation. Surface its location, evidence and limitation. Do not silently drop it, guess `any`, or execute the application to improve coverage.

`discover` reports candidates and diagnostics for review without editing the configuration. An extension supplies a non-conflicting kind, version, option decoder, discovery and a sound fingerprint or no cache. Reuse an existing protocol generator for another language. Prove supported and unsupported inputs with conformance cases. Do not add a framework package, command branch, public entry or runtime dependency per reader. Preserve D15's explicit live introspection and D19's distinction between static web generation and consented observation.

Under D01/P01, `tinfra/codegen` handles portable `mergeContracts` and independent emission, not a configured workspace. `tinfra/adapters` is for port authors. `tinfra/project` owns project operations; the CLI renders their progress, structured diagnostics and exit outcome per [ADR 0024](../../../docs/decisions/0024-command-operations-in-the-sdk.md). For example, `generateProjects({ target: 'orders' })` ↔ `tinfra generate orders` and `checkProjects({ target: 'orders' })` ↔ `tinfra generate orders --check`; the `target` option is illustrative. `tinfra discover orders` has no SDK function yet: `discoverWeb` covers web discovery only, and the name of the general operation needs approval with phase 4. Resolve the project by its config location, not the target's short name. The SDK returns drift as data; the CLI fails on drift and distinguishes invalid inputs from unverified live evidence. No second compiler or transport in Kit or the CLI.

#### One project, one import per contract

The effective root is the command override, configured root or `.tinfra`, in that order. Emit executable ESM with matching declarations throughout the dependency chain. These are **consumer files** in the project, not additional `tinfra` package exports.

| Public entry                                         | Named export | Responsibility                                                                                                                                                           |
| ---------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<root>/project.mjs` + `project.d.mts`               | `project`    | One typed view of the original project for `test`, `start` and `run`. No contract re-exports.                                                                            |
| `<root>/contracts/<binding>.mjs` + matching `.d.mts` | `contract`   | One independently importable HTTP operation set or gRPC descriptors per binding, without loading the configuration, a driver, compiler or service. No project re-export. |

A relative import suffices. For example, a test beside the configuration imports `{ project }` from `./.tinfra/project.mjs` and `{ contract as orders }` from `./.tinfra/contracts/orders.mjs`. No generated `index`, client table, schema namespace, manifest or private file is a second public route to that contract. A binding named `project` cannot shadow the project entry.

An author can shorten the **same paths** with a package's native `imports` map. Never reserve or replace `#project`, edit existing mappings during generation, require a second TypeScript configuration or install a resolver. Give another project its own root and, if desired, prefix.

```json
{
  "imports": {
    "#shop": "./.tinfra/project.mjs",
    "#shop/*": "./.tinfra/contracts/*.mjs"
  }
}
```

The following proposed storefront has two generated services and a test-isolated database with a known schema. Its contracts are the lab's example shapes, not a description of Go checkout. The client API is D05, not the 0.10.0 lab syntax.

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from '#shop';

const test = project.test(vitest);
test('stores an order for the current customer', async ({ orders, accounts, db }) => {
  const user = await accounts.client.getMe.call();
  const order = await orders.client.createOrder.call({ body: { totalCents: 4200 } });
  expect(order.customer.name).toBe(user.login);
  expect(await db.client.count('orders')).toBe(1);
});
```

Generate `orders` and `accounts` in either order. The same `project.test()` offers every declared resource and preserves manual types, primary and named clients, output types, scopes and runner options. Separate names with the same operation ID stay separate. No per-service test builder, repeated `bind`, manual intersection, global declaration merging or `needs` just to recover inference. D03 still selects actual resources; type visibility never starts them. Use `include(prefix, project)` only to compose different projects, not to recombine outputs of one project.

```ts
import { contract as orders } from '#shop/orders';
import { http } from 'tinfra/protocols';

const extended = http.merge(orders, health);
const lost = http
  .faults(net)
  .loseReply({
    service: 'orders',
    operation: orders.createOrder,
    status: 201,
  })
  .once();
const placed = await page.observe(orders.createOrder, pay);
const id = placed.expectStatus(201).data.orderId;
```

These are independent uses of the same descriptor. `pay` performs one action; observation sends nothing. Declaring `lost` does not activate it. It has no `when`, so it needs a route no other scenario uses. D07/P07 still require `during`, a compatible authorized route and proof of application. A contract identifies a method and route pattern, not a particular origin, proxy or tab. Require explicit disambiguation; never treat an ID or a matching HTTP status alone as correlation. Preserve manual merge collision checks and D20's evidence limits.

#### Partial generation and a fresh checkout

- **No output yet.** The source-only configuration and handwritten clients load and type-check. The editor knows the declared graph there, not the operations of an unread document. A test importing a missing public entry can show the native missing-module diagnostic (`TS2307` in the probe). Tinfra names the project, target, effective path and exact generation command in its own diagnostic. No editor plugin, stub, install hook, hidden service or catch-all import fallback.
- **First target.** `tinfra generate orders` emits its contract, required generator dependencies and the typed project view. Then `tinfra test --only=orders …` can run the relevant tests without `accounts` inputs, runtime files or declarations. An ungenerated client offers no invented methods; selecting it reports how to generate it. Its resource name is still known. A test that genuinely consumes both clients needs both generated. Selecting a file does not exempt other files from a user's whole-workspace `tsc`.
- **More targets.** `tinfra generate accounts` adds the second client's types to that same view. A viable design is to assemble isolated type contributions keyed by project, binding and protocol, preserving compatible siblings without hard imports into their generated modules. Refuse lost updates on competing writes. Do not execute, repair, remove or certify unrelated outputs. A last-generated type is not proof of freshness. Rebuild the view deterministically on complete generation; remove obsolete entries only with ownership evidence.
- **Selection and execution.** Check all targets by default. Apply an explicit target or `--only` consistently in CLI and SDK before checking unrelated sources. Follow explicit generator dependencies, not every runtime `ref`. A test importing a separate contract directly must include its target in preparation or generate and check it separately. Neither that import nor `--only` requests acquisition. Ordinary managed runs check the selected artifacts before acquisition. `test --generate` prepares them before loading dependent tests. No fixture pre-scan or eager host acquisition. Editing, deleting or renaming an operation updates completions and validators after regeneration, without changing config or test imports.
- **Root and identity.** Match project, binding, protocol, effective root and artifact revision before use. Reject competing project owners of one destination. Protect digests and symlink boundaries. `--output` cannot redirect a static editor import. Use that root's public path or an explicitly configured profile shared by TypeScript, runner and runtime. Fail with the conflicting destinations before using a stale alternative. A fresh worker after generation avoids cached transitive modules; versioning just the top import URL does not. Validate long-lived SDK and watch processes separately.
- **CI.** With committed deterministic outputs and manifest (the §6.4 default), install pinned dependencies and prepare upstream inputs, then run `tinfra generate --check` **before** any regeneration, followed by type-check and tests. This gives immediate editor types after install. With explicitly untracked output, run `tinfra generate` before `tsc --noEmit` and tests on every clean checkout. Checking just-written files tests consistency, not drift against a reviewed revision. Deleting all generated output must be recoverable by the same command with unchanged inputs. Keep caches out of version control; record the artifact policy in an ADR before implementation.

**Cache correctness.** The [current OpenAPI fingerprint](../../../packages/tinfra/src/project/generation/adapters.ts) filters directory names and extensions, unlike the [document resolver](../../../packages/tinfra/src/sources/compiler/documents/load.ts). Reimport the actual reachable local graph on both check and generation, including transitive and shared `$ref`s, without a directory discovery cache. Resolve root authorization on every read. No extension list, timestamp, former canonical path or previous set of hashes proves the graph unchanged. A future optimization may cache emission from verified inputs, not relax this rule. Other adapters must account for resolution, content, options, tool/plugin versions and all relevant dependencies or disable reuse. Check without evaluating prior outputs, writing project artifacts or refreshing a discovery cache. Do not claim that trusted configuration loaders perform no transient filesystem I/O.

#### P10 experiments — evidence, not implementation acceptance

Independent lab, `tinfra@0.10.0`, TypeScript 6.0.3 (Bundler and NodeNext), Node 26.15.0, Bun 1.5.0, Vitest 5.1.2. Additional checks on Node 24.21.0 covered selected execution and compiled RPC. These were isolated consumer runs, not changes to this repository.

- **HTTP:** 22 groups passed from a source-only copy and lockfile with `npm ci`, no generated files, caches or consumer `tsconfig`. Two projects called a service `api`; composing them preserved both clients. Named output profiles ran the same tests on all three runners. Each TypeScript mode rejected 11 incorrect uses per profile. Collision probes showed TypeScript `paths` and Vite aliases can shadow package imports. A new process saw a renamed operation while a query on the top-level module alone retained the old nested import.
- **Selection:** the released `test --only=api` failed on an unrelated missing input. `testProjects({ project: 'api', only: ['api'], … })` ran that same Node test. The external harness isolated even malformed unselected declarations. Its per-binding project exports and duplicate contract paths are **not** the final layout. A separate language-service model used the emitted client types with one three-binding `project.test()` in both resolution modes: no entry gave a missing-module diagnostic, partial generation offered all three resource names but no absent client, and both clients completed independently after generation. This does not prove a production incremental writer or live editor refresh.
- **Operations:** external glue over the real manifest and clients reused a generated operation in a manual merge, a scoped proxy and a Playwright observation on Chrome 154. The origin returned 201, the page received 502 once and the next request received 201. Two matches, no match and a malformed 201 were rejected with no replay. This was not a new proof of D20–D22, retry idempotency or production capture bounds.
- **gRPC:** 15 blocks passed, including regeneration from a real descriptor, 14 negative type cases per mode and root, and compiled unary, server-streaming, client-streaming and bidirectional calls on Node. The compiled calls also ran on Bun and Vitest. Node's direct TypeScript loading failed on missing `.js` siblings and a non-erasable enum; a consumer compilation was required in the experiment. D23 places that responsibility on generation, not users.
- **Cache:** the fresh-import path matched cold regeneration in 11/11 controlled cases. The released cache missed seven changes or input errors, including a same-size, same-mtime transitive edit through `user.schema`, reference removal or redirection, a missing document, a path leaving the root, a retargeted alias and a dependency under `node_modules`. Rehashing only the old canonical files also missed alias changes. `--check` left outputs and discovery caches untouched; Vite could change the timestamp of its empty temporary directory.

## Conceptually approved refinements

### P01–P03, P11 — Public responsibilities

Use the seven D01 values, the seven domain entries and the runner-specific integrations. One opening operation handles self-contained resources; opening a resource with unresolved references fails before acquisition. For example:

```ts
import { open, tinfra } from 'tinfra';
import { docker } from 'tinfra/engines';
import { compose, network, postgres } from 'tinfra/resources';

const stack = tinfra.use(docker()).include(compose('./compose.yaml'));
await using db = await open(postgres(), { plugins: [docker()] });
await using net = await open(network({ services: { billing: billingUrl } }));
```

Keep installed built-ins separate from evaluation. Declarations must not load other implementations or depend on a bundler removing them. Generated code cannot assume a dependency hoisted from `tinfra` is available to the consumer. P03 keeps factory-first values (D02); P11 names the owner of migration history (D11). These decisions do not freeze the visibility of every type or helper.

### P04–P06, Q02 — Ownership and recovery

- One acquisition per node and owning scope, including a shared failure for concurrent waiters. Complete rollback before admitting any fresh attempt. Keep the shared failure for the managed run: another test or runner retry does not silently repeat a failed job. Only a new explicit script request after confirmed release, no residual effects and a healthy session may retry. A stopped seed process does not prove its writes rolled back.
- Block an uncertain node and its dependents. If the uncertainty cannot be confined, or a ready lease dies, fail the session and notify waiters before teardown. Recover only provably owned orphans. Caller timeout is not proof the provider stopped. Handle late lease delivery under cleanup ownership.
- Restriction (`--only`), preparation (D23), optional `preload` and acquisition are separate. Preload only selected shared nodes before runner startup, respecting startup deadlines. No preload by default. `onReady` means the run accepts requests, not that every binding exists. A cold host has empty outputs. No prewarming an unauthorized binding.
- Keep a minimal versioned, authenticated loopback exchange for managed runs: run/request identity, requested names, scoped outputs or deferred bindings, and structured failure/rollback evidence. A caller owns its wait, not shared startup. Never inherit the token into application processes. Host loss is failure, not permission to start another host. No broker, heartbeats or per-worker release RPCs. Validate token delivery and host-loss detection with actual runners. R1 and R3 settle direct mode and disposal.

### P07 — Duration is not frequency

A concrete HTTP selector must be completed with `once()` or `always()` before use. `faults.loseReply(selector).once()` consumes the first qualifying **response** atomically, not the first request before status is known. `faults.latency({ service: 'billing', delayMs: 200 }).always()` affects every eligible match while active. `faults.unreachable({ service }).once()` and `faults.respond({ service, status: 503 }).always()` act before forwarding. The discovery catalog is a plan of individual disruptions, not a concrete selector.

`during<T>(fn: () => T): Promise<Awaited<T>>` arms before invoking the action, stops admitting matches on exit, settles or cancels pending injections within a bound and restores routing on every exit. Reuse creates a fresh activation. Inside a check, rearm per fresh scenario, never per retry. Preserve `once` consumption across replays and apply `always` to subsequent submissions. Setup, `read` and `verify` must not consume or suffer the fault. If isolation or a required match cannot be established, do not claim success.

Toxiproxy is a possible future engine, not a dependency decision. A TCP adapter works on links and byte streams. It must not advertise HTTP selectors or one-response guarantees it cannot prove. Do not equate socket reset, service unreachable and a committed HTTP response deliberately suppressed. [Nock](https://www.nockjs.dev/guide/repeat-persist-optional.html), [Playwright](https://playwright.dev/docs/api/class-page#page-route) and [Toxiproxy](https://github.com/Shopify/toxiproxy#toxics) illustrate the different granularity and defaults.

### P08 — Retry evidence without manufacturing a response

```ts
type TransportCode = 'timeout' | 'connection_refused' | 'connection_lost' | 'dns';
type TransportError = Error & {
  readonly code: TransportCode;
  readonly cause: unknown;
  readonly phase?: 'dns' | 'connect' | 'before_response';
};
type Attempt<R, S> = { readonly state: S; readonly durationMs: number } & (
  | { readonly kind: 'response'; readonly result: R }
  | { readonly kind: 'transport'; readonly error: TransportError }
);
type RetryOnce<R, S> = (attempt: Attempt<R, S>) => boolean;
```

For a replay-safe operation, `retryOnce: a => a.kind === 'response' ? a.result.status === 502 : a.error.code === 'connection_refused'` inspects the first eligible attempt after `read`. It can authorize at most one replay with the same key. Checkout returning 502 and any gRPC status, `UNAVAILABLE` included, are protocol results, except `DEADLINE_EXCEEDED` after the call's own deadline, which is `timeout`. A confirmed per-call timeout, refused or lost connection or DNS failure is transport evidence. Retain cause and known phase; `TypeError` alone proves nothing. A cut after sending or a deadline **does not prove a write failed**.

Do not consult the predicate for unknown errors, programming faults, assertions, schema errors, user/test aborts or exhausted budgets. Recheck cancellation before replay. A replay may clear a refused connection, a timeout or a DNS failure. It never clears a `connection_lost` that no planned fault cut itself: the application closed that connection, so the check fails. In gRPC a closed port and a lost connection are both `UNAVAILABLE`, a crash that no replay clears. A terminal missing response fails with history, not `verify` with a fictitious result. `during` remains available for deliberately asserting a transport exception. Compare [Undici](https://github.com/nodejs/undici/blob/main/docs/docs/api/Errors.md), [gRPC status codes](https://grpc.io/docs/guides/status-codes/) and [Jepsen histories](https://github.com/jepsen-io/history).

### P09 — Adverse reference policy

For sustained 100 ms latency, run both serial orders twice and the requested pairs with that same plan, resetting state for each. A separate healthy smoke test may expose a system already broken, but is not a substitute for comparable references. For one-shot loss the first eligible call might belong to A in one order and B in the other. Compare only when the observed target and effects support the comparison. Missing attribution, an unstable control or an ambiguous write must not become a fabricated business refusal or a race verdict. State the reason for insufficient evidence. A separately established invariant violation still fails. For exact sequencing prefer ordinary assertions inside `during`; a single outer activation does not magically rearm a consumed one-shot for every control. See [Lincheck](https://kotlinlang.org/docs/lincheck-results-validation.html) and [Porcupine](https://github.com/anishathalye/porcupine) for the distinction between observed executions and a supplied model.

### P10 — Resolved: generated contract association

D23 replaces the provisional erased type import. The source declaration is the only input the author maintains. The typed project and pure per-binding contracts are outputs. Validate the integrated implementation in phases 4–5. The [public inventory](public-inventory.md) lists the approved names.

### Q03–Q05 — Approved cross-cutting behavior

**Q03 · Evidence.** Reuse a typed operation in an authorized route selector, e.g. `http.faults(net).loseReply({ service: 'billing', operation: invoices.createInvoice, status: 201, when }).once()`. Method and route template are the alternative when no contract exists. Do not accept conflicting selectors. Preserve D20–D22 and P07–P09. A descriptor, socket, arrival ordinal or quiet period cannot establish identity. Unprovable attribution is not coverage. Close admission on completion or cancellation and restore before reuse. Quarantine a route whose restoration failed and preserve both outcomes. R5 settles the data plane and attribution; it does not permit approximating either.

**Q04 · Option C.** Keep domain exceptions and native protocol results. `CheckError` replaces `Fragile` for failed or incomplete checks. Keep local causes and cleanup failures separate from an immutable, versioned projection obtained with `TinfraError.diagnose(value: unknown)`. Preserve the original user assertion, test frame and diff in the managed runner when possible. Do not install a reporting `toJSON()` on exceptions, copy runner-specific assertion fields, trust `instanceof` across workers or traverse arbitrary thrown objects. Unknown values stay unknown.

Every exported error class extends `TinfraError` and keeps its domain data. `TinfraError.is(value)` narrows to the family, even across installed copies. Use the class guard, for example `HttpStatusError.is(value)`, before reading class-specific fields. Several problems are read in `issues`. Built-in codes use snake_case; do not rewrite codes supplied by users or by a wire protocol. No error carries the request, its headers or its credentials.

```ts
try {
  await check.resilience(scenario);
} catch (error) {
  const diagnostic = TinfraError.diagnose(error);
  if (diagnostic.kind === 'check') {
    const report = diagnostic.report;
    if (report.verdict === 'incomplete') showReason(report.reason);
    else showViolations(report.violations);
  }
  throw error;
}
```

Record failure presence independently of the thrown value. Retain the primary failure, even if cancellation, multiple releases or reporting fail later. A failed release alone fails execution. Transport only validated, bounded fields (version, kind, stable code, safe context, check report when applicable, cleanup, truncation and known omissions). Preserve the distinction between an interrupted response with observed status and no response under P08. An invalid or incompatible diagnostic must never turn a failure into success. Keep raw causes, credentials, payloads, query strings and arbitrary stacks out of Tinfra's serialized output even in verbose mode. This is not a promise to censor user code or another runner's terminal.

Example: the CLI can show `resilience/verify: assertion_failed; billing 201; checkout 502 → 201; also db/release: resource_failed` without serializing an assertion's sensitive values. Keep process outcome separate from check verdict. The exit code follows §4.6: 130 for cancellation, then 3 for infrastructure or internal failures, 2 for configuration and 1 for a failed test or an `incomplete` check. The report still shows the test failure first, even when the code is 3. See the [CLI delta](specs/cli-output/spec.md).

Authorization belongs to the effective target and action, not repeated check options. For example, `allow: { faults: ['createInvoice'] }` on a borrowed binding authorizes neither a different operation nor generated input variation. Recheck destination, ownership, capability and authorization on replacement. Before automated work, require resolved scope and bounded permission for borrowed targets and deny unproven targets. A handwritten callback or manually calling a generated client is an author action, not a sandboxed automation plan. No implicit borrowed migration, reset, adoption or deletion. Other consent, isolation, TLS and network restrictions still apply. R2 adds optional ceilings; it does not change whether §11 applies.

**Q05 · Limits.** Use positive, bounded work where required and public durations in milliseconds, monotonic clocks for elapsed time and the earliest applicable deadline. Cross-process waits consume remaining time, not an unrelated process's monotonic timestamp. Do not reset the campaign on a new variant or retry. Distinguish assertion timeout, incomplete exploration, call timeout and test cancellation. Cleanup has one deadline for the whole project, separate from the grace period for each stop. Measure transient allocation, retained evidence, queue depth and drops separately per worker. TCP, shrinking, persistent replay, combined faults, event protocols, OpenAPI sequences and additional cleanup strategies remain outside the approved scope.

**Defaults approved on 2026-12-31.** Allow 10,000 ms for a container or process to stop and 60,000 ms for all cleanup. The project may change the cleanup deadline. Each exploration defaults to at most 500 scenarios, 5,000 injections and 120,000 ms, subject to R2. These are ceilings, not a request to run that much work. `eventually` still needs its own timeout. See the [measurements](execution-plan.md#values-to-approve-on-the-way).

### R1–R5 — Approved refinements

The maintainer approved these rules after the follow-up labs. They are design decisions, not implemented behavior. Option names such as `limits`, `maxInjections` and `when` are proposed spellings until the API report of their phase; Q01 approved the exported names, not every option.

| ID  | Rule                                                                                                                                                                                                                                                                                         | Known limit                                                                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | `project.test(runner)` takes no owner option. No trace of `tinfra test` means each file owns what it opens. Any trace means use that host or fail before acquiring anything.                                                                                                                 | If the launch mark and the connection are both lost, the run looks direct. The host can notice only afterwards, by missing admissions.       |
| R2  | Optional `limits` on the project and the binding, applied per check. A check belongs to a project when it gets the test's `signal` or that project's faults. The lowest value wins; asking for more is refused; exhaustion is `incomplete`. `maxInjections` is separate from `maxScenarios`. | Not a quota for a whole run: independent files have no shared counter. Calls the author writes are not limited.                              |
| R3  | `await using` suffices. `close()` is optional, idempotent and delivers its failure once. `project.test` and `project.run` show the body's failure first. A release that hangs fails the test.                                                                                                | A handwritten `await using` throws `SuppressedError`; Vitest and Bun print neither message. `process.exit` and `SIGKILL` skip disposal.      |
| R4  | A type is public only if a caller must write its name. The root keeps its approved values and few types; the rest live in their domain.                                                                                                                                                      | Existing type imports can break. The [public inventory](public-inventory.md) applies the rule and lists the 54 withdrawals.                  |
| R5  | The proxy streams both ways. A fault needs `when` or a route no other scenario uses; otherwise nothing is injected and the check is `incomplete`. WebSocket, other upgrades and HTTP/2 are refused with a clear error in 1.0.                                                                | Two calls with the same data cannot be told apart. An abandoned upload can reach the service in part. Process memory is lower, not constant. |

```ts
export const project = tinfra
  .configure({ limits: { maxScenarios: 50, timeoutMs: 60_000 } })
  .bind('billing', external({ url }), {
    client: http.bind(billingContract), // `allow.faults` uses the names of its operations.
    allow: { faults: ['createInvoice'] },
    limits: { maxInjections: 5 },
  });
```

`when` receives a read-only view of the request, typed by the operation when there is one, and the scenario's `id`. `FaultRequest` in the examples is an illustrative name for the untyped view: method, path, query, headers and a bounded copy of the body as `unknown`. The body keeps flowing while the copy is taken. Only faults that act before forwarding wait for the decision.

**Lab evidence, external and not acceptance.** The proxy, launch and limit rules ran as prototypes, not as Tinfra code.

- R1 and R3: 112 checks on Node, Bun and Vitest passed. A control that fell back to local ownership acquired once per file and still finished green. With `node:test`, a release that hung with nothing else active left the test green in 0.10.0.
- R2: two scenarios produced five injections, so one shared counter does not bound traffic. Four independent owners admitted 20 actions under a limit of 5, so the limit is per check.
- R5: with a 256 MiB body on Node, the released `network()` used 881 MiB of extra memory on download and 858 on upload; the prototype used 71 and 39. It also delivered the first event of an open stream and propagated cancellation. Selection by `when` was run with small bodies only. TLS, HTTP/2, upgrades, trailers, `100-continue` and high concurrency were not run.

**Body copy, approved 2027-01-01.** The copy that `when` reads holds 1 MiB for each request, the limit already used for responses. `when` runs once for each request, with the copy taken: a fault that acts before forwarding waits until the body ends or passes the limit. Past the limit the request is still forwarded whole, reading `body` throws and the check is `incomplete`. In the prototype, with a body of exactly 1 MiB, the copy added 13 MiB on Node and 7 MiB on Bun for one request, and 221 and 150 MiB for 64 at once. A limit of 4 MiB took Bun to 927 MiB. TLS and HTTP/2 were not measured.

### Critical defect — Vitest false positives, corrected in 0.11.0

**Released in 0.11.0 with [#285](https://github.com/tinfra-dev/tinfra/pull/285), not by this PR.** Its requirement is already canonical, and the `local-projects` delta extends it to every runner. Two related paths stay open for phase 3: a `vitest.config.*` that exits while Tinfra plans the run, and `process.exit(0)` inside `node:test` or `bun:test`. In the [launcher at the reviewed revision](https://github.com/tinfra-dev/tinfra/blob/06b6487ab83e8139a8309ded2b0b21c71f4c37d6/packages/tinfra/src/project/test-run/launchers/vitest/launch.ts#L96-L163), before that fix, a truthiness check dropped falsy rejections and a child could exit zero without confirming the outcome, which could give a green run with no test body executed.

Require regression cases for config, reporter, test, abort and shutdown, including `undefined`, `null`, `false`, zero, empty string and `NaN`; exercise failed execution plus failed cleanup, premature exit, malformed, missing, oversized or duplicate messages, lost IPC, nonzero exit after apparent success and a hung close. Success requires positive evidence of completed work **and** confirmed cleanup **and** a normal successful exit. Preserve earlier failures when a later message is missing. Do not make a polling workaround, wholesale listener removal, raw stack transport or a prototype grace period part of the contract.

### Parallel review evidence — external, not acceptance

Independent labs against the reviewed branch and `tinfra@0.10.0`, Node 26.15.0, Bun 1.5.0, Vitest 5.1.2 and TypeScript 6.0.3. These are controlled cases, not incidence estimates. No lab assets are part of the PR.

| Review          | Observed result and limitation                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A · Launcher    | npm CLI: 4 false passes in 10 default-path scenarios, 3 without executing the test body; 6 with inference off. Separate 58-case launcher matrix: 22 false successes and 3 hangs beyond 12 s on the baseline, all 58 candidate expectations met. Excludes the legitimate success and two candidate-specific protocol probes from the defect count. Not a complete or hardened IPC implementation.                                                                         |
| A · Diagnostics | All 144 expected falsy failures surfaced across three runners. A frozen diagnostic from `toJSON` lost stack and diff in Vitest; the same exception without it and the original assertion retained both. Two physical copies of 0.10.0 failed cross-copy `instanceof`. Raw errors lost class across four channels, while a narrow validated envelope retained the code and secondary failure. The probe handled 24 arbitrary values and 13 unusable messages per runtime. |
| A–D · Checkout  | In each runner, real local HTTP and SQLite recorded a committed invoice, a lost upstream 201, Checkout 502, one explicit retry returning 201, two invoices including an orphan, one order and a failed release. Both failures survived. This is **not** the Go/PostgreSQL four-topology gate or proof of general isolation.                                                                                                                                              |
| B               | Two concurrent failing waiters acquired twice; two independent 300 ms providers took 628 ms; a non-cooperative provider returned a 100 ms timeout after about 1 s. The callback error could be masked by release. Controlled providers, not container benchmarks. A separate 6 s wait exceeded default Vitest and Bun test deadlines but not Node's.                                                                                                                     |
| C               | Late untagged traffic could consume a later case's fault. With a 256 MiB transfer, sampled process RSS grew by 101 MiB directly vs 854 MiB through the released proxy. A local SSE stream delivered directly in 29 ms but no byte arrived through the proxy within 3 s. Not a supported streaming guarantee.                                                                                                                                                             |
| D               | At 100 / 1,000 / 10,000 operations a synthetic project declaration took 742 / 733 / 972 ms to first completion, 17 / 16 / 20 ms warm, 559 / 576 / 796 MiB peak process RSS. Three NodeNext processes per size, five edits each, one consumer, shared shapes and `skipLibCheck`; not the final D23 writer or CI thresholds.                                                                                                                                               |
| E               | Factory-first `value` inferred the disposer argument in sync and async cases in both TypeScript modes. Options first inferred `unknown`, even with `NoInfer`. Root import median 118 ms on Node and 94 ms on Bun across nine fresh processes with warm OS cache. Identical standalone HTTP runtime output loaded with npm but failed in isolated pnpm because it imported an undeclared hoisted `ajv`.                                                                   |
| E/F             | 657 name/entry pairs in the checkout, including 506 root names (153 values), plus 73 declarations referenced but not exported from the root report. The four published packages were 0.10.0; the checkout exposed `TestContext` additionally and had pending behavior changes. Internal usage counts are not a public adoption metric.                                                                                                                                   |

## Consolidation still required

- **Q01 — Public inventory: approved.** The [public inventory](public-inventory.md) assigns each of the 657 current exports. The maintainer decided:
  - Withdraw 54 names: 17 that the approved design already replaces, four source errors, four shortcuts and Kit's 29 component authoring exports.
  - Use one `SourceError` with the framework in `kind`. Rename `KitError` to `ProjectError`. Export `StreamCallError`.
  - Group 59 advanced functions under named values such as `conformance` and `artifacts`.
  - Stop exporting 15 internals.
  - Move `sweep` to `check.sweep`, for any runner, and make it finish by itself.
  - Keep 207 root types importable; 128 appear only in signatures. A type that breaks a consumer's `declaration: true` stays public.
  - Augment `TinfraSources` in `tinfra/codegen`.

  Phase 1 still needs the registry changes, the ADR review and the approval of each API report. Hiding the 128 types has not been tried against installed consumers.

- **Q06 — Distribution and timing: approved.** See the [release plan](#q06--approved-release-plan). It approves the order and the rules, not a date or a publication.

### Q06 — Approved release plan

| Version | Contents                                                 | Breaking changes                      |
| ------- | -------------------------------------------------------- | ------------------------------------- |
| 0.11    | Published: the fixes of `main` and the Vitest correction | Only those its release notes announce |
| 0.12    | The whole redesign, phases 1–11                          | All of them, once                     |
| 0.13+   | Only if real use shows that a design decision was wrong  | The correction                        |
| 1.0     | The last 0.x without anything breaking                   | None                                  |

- **One release for the redesign.** Users adapt their code once. The cost is that design errors surface late, so every wave of the [execution plan](execution-plan.md) is tried in real projects before the next one starts.
- **One shared branch.** Each block of a phase is reviewed in its own PR into the redesign branch, which enters `main` once, when the eleven phases are accepted. That merge is a squash like any other: `main` gets one commit and the detail stays in the PR of each block. `main` stays releasable for fixes, and its changes are brought into the shared branch regularly.
- **Old names disappear in 0.12, with their replacement.** No alias, deprecated export or second reader.
- **Trials use the packages that each PR already publishes to pkg.pr.new.** At the end of each wave, install them in a real project and in the website demos. Neither npm prereleases nor a change to the publishing workflow is needed.
- **A trial proves which CLI ran.** A preview carries the version number that npm already has, and `pnpm exec tinfra` or `bunx tinfra` can download the published CLI for it. Install `tinfra` and `@tinfra/cli` of the same preview, run the installed `tinfra-cli` and record its path. Test the launcher itself with the packed files.
- **A migration guide, no migration tool.** It shows the code before and after each change and is checked by upgrading the trial projects from 0.11.
- **Code generated by an earlier version stops the run** and names the command, `tinfra generate`. Nothing is regenerated without being asked and old formats are not read.
- **1.0 makes everything public stable.** A `^1.0.0` range accepts 1.1, so nothing public may be a preview. What is not ready stays out of 1.0. Suggested wait: four weeks after the last breaking change; the maintainer confirms it before 1.0.

These rules fit §21.3: a breaking change before 1.0 needs at least a minor version. Each publication still needs its own authorization.

**Still open, with the moment to decide:**

| Point                                                                                                    | When                  |
| -------------------------------------------------------------------------------------------------------- | --------------------- |
| Member names of `drivers`, `sourceAdapters`, `componentSources`, `contracts`, `digests` and `components` | API report of phase 1 |
| Types that installed consumers turn out to need                                                          | Phase 1               |
| Name of the connection that `project.runtime.host` offers and the member names of `conformance.runner`   | API report of phase 3 |
| Callback shape of `check.sweep` and the error type of `check.eventually` on its deadline                 | API report of phase 6 |
| SDK function behind `tinfra discover <binding>`                                                          | Phase 4               |
| Wait before 1.0                                                                                          | After 0.12            |

**Approved after the specs were brought up to date:**

- **An application that answers 500 by design.** Nothing replaces `allowCrashes`. The author turns that answer into a refusal inside `run`, with `new Response(null, { status: 409 })`, so no option can hide a real crash.
- **A connection that the application closes.** The check still fails, but reports `connection_lost` instead of a crash.
- **An error thrown by `run`.** It fails the check. Only an explicit refusal or one that the protocol states counts as a refusal.
- **Errors from outside Tinfra.** The terminal shows only their name and safe code, also with `--verbose`. The original error stays in `cause`. The cost: a mistake in your own `tinfra.config.ts` shows the file, the stage and `TypeError`, not its message, until you read `cause` from code.
- **`conformance.runner`.** Approved with the connection that `project.runtime.host` offers to external runners. The suite must also pass from a package outside this repository.
- **TypeSpec.** One `entry` per binding, which may import other modules.
- **Missing executables and invalid deadlines.** Each group of resources is checked just before it starts. The error can arrive while the resources of other tests are running; `tinfra doctor` checks every executable without starting anything.

## Independent review of 7466958a

Every finding was contested first, with 0.11.0, small prototypes and type checks. These changed the specs:

| Area          | What was wrong                                                                                                                                   | Now                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Checks        | Two definitions of refusal; a thrown bug could pass as one, and a replay could hide a 500                                                        | One classification, excuses only for a fault that explains the answer, no pass without a minimum of work |
| Small changes | The deltas dropped the control of the original case, its budget and the fault on a new call                                                      | Restored                                                                                                 |
| Lifecycle     | `expect` had no fixed moment; two requirements still promised that nothing had started                                                           | One check per owner, before release                                                                      |
| Databases     | Introspection could migrate retained data with `history: 'migrator'`                                                                             | It rejects before anything runs                                                                          |
| Documents     | A schema that changes its own output could be written and then fail on every read                                                                | Refused before writing                                                                                   |
| Diagnostics   | The terminal could print secrets of a foreign cause, or lose the original error                                                                  | The rules of Q04 in the CLI delta                                                                        |
| Types         | A union name could omit page parameters or insert the row of another table; public declarations reached `effect`                                 | Name and value typed together; no `effect` in declarations                                               |
| gRPC          | The required error contradicted the quiet end after `cancel()`                                                                                   | One rule by who cancelled                                                                                |
| Omissions     | TypeSpec still used the old source kind; `publish` had lost its count, invalid scenarios their stable code and `with` the options of its binding | Restored or replaced, with migration rows                                                                |
| Extensions    | Nothing replaced the way an external runner shares resources between workers                                                                     | A connection from the host and `conformance.runner`                                                      |

Discarded: ports for external databases and protocols already work without changes to Tinfra.

### Second review: when a fault excuses a crash

**Applying a fault does not prove that it caused the crash.** `net.survives` 0.11.0 prints `Survives all 4 tries` for an application whose independent bug answers 500 on the disturbed calls. In a model with a real proxy and a small application, on 34 cases, the earlier rule passed 14 of 18 broken applications. The present rule passed none.

| Rule tried                                                          | Broken applications that pass (of 18) | Correct applications that fail (of 16) |
| ------------------------------------------------------------------- | ------------------------------------- | -------------------------------------- |
| Any crash while a fault was applied                                 | 14                                    | 0                                      |
| Depends on the kind of fault only                                   | 6                                     | 7                                      |
| Only if a replay repairs it                                         | 3                                     | 10                                     |
| No excuses                                                          | 0                                     | 16                                     |
| **502, 503 or 504, and the fault failed the call or still held it** | **0**                                 | **4**                                  |

The four that fail have a clear way out:

- Two answer 500 because a service failed. Answer 502, 503 or 504, or translate the answer inside `run`.
- One closes its own connection. It must answer.
- One gives up on its total time after the delayed reply had arrived. Use a longer `delayMs`.

**What no check can see:** a fault that fails a call and an unrelated bug that answers 502, 503 or 504 in the same submission. The report names every excused answer and its fault. `verify` still runs. The rule is measured in the model, not in 1.0, which does not exist.

**Two concurrent submissions.** In the model, one purchase that loses its reply and answers 502 beside a healthy one, and one that recovers beside an unrelated 503, leave the same evidence: one success, one gateway error and one fault, 20 of 20 each. So a pair that needs the fault to pass is `incomplete`, also for a correct application. A pair in which both answer, and any sequential submission, are judged as before.

**gRPC status.** The general rule called every non-OK status a refusal, and a scenario said otherwise. With 0.11.0 on Node and Bun, a closed port, a DNS failure and a lost connection all give `UNAVAILABLE` and differ only in their text. The same forced shutdown gives `CANCELLED` on Node and `UNAVAILABLE` on Bun, 20 of 20 each. So both are crashes, and gRPC never reports `connection_lost`. A server can answer `DEADLINE_EXCEEDED` in 52 ms of an 8 s deadline, so only the call's own expiry is a `timeout`. That expiry can arrive about 1.4 ms early, so phase 5 records who ended the call and sets a small tolerance.

**An answer over the client's limit.** A reply over 4 MiB ends as `RESOURCE_EXHAUSTED` in the client after the server did the work and ended OK. In 26 cases on Node and Bun, 20 runs each, every status that the client made had no trailers, and a quota refused before headers had them. The reverse is not proven: a server that sends headers and then the status without a trailer looks the same as the limit. So without trailers the check fails and never counts a refusal. Turning off the limit of `grpc-js` to check the size in Tinfra was rejected: a 1 GiB compressed reply took 2,145 MiB of memory instead of 87.

Still not told apart in gRPC: a server deadline that ends together with the caller's, and a refusal that the server itself reports after doing the work.

## Breaking changes and consumer migration

| Today or existing preview                                                                                                                          | Target / consumer action                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Specialist root imports, legacy package paths, generated code targeting the root                                                                   | Move values and types to their owners. Regenerate through the approved generator, including web augmentations, database schemas and scaffolded demos. Update CLI and Kit imports, not command intent.                                                                                                                                                                                                                     |
| `use(importer)`, `bind(..., { schema, store, documents, contract })`, broad `with`                                                                 | Use `include(importer)` and keep factory-first `value`. Resource-specific configuration moves to declarations; `client` and `clients` consume compatible endpoints. Revalidate replacement permissions.                                                                                                                                                                                                                   |
| Environment `{port}`, `port` / `hostPort`, a single container output address                                                                       | `listen` for processes; named protocol endpoints for containers. Preserve argv injection. Remove phantom address fields and reject output collisions, URL-as-port and incompatible clients.                                                                                                                                                                                                                               |
| Saved Kit manifest v1                                                                                                                              | Rebuild with `manifest.plan()` for v2. Use `listen` on processes, `endpoints` on containers and `container.image` on databases. Validate before writing or probing; never reinterpret an old environment placeholder as literal input.                                                                                                                                                                                    |
| Flat container overrides, `binds` + `:ro`, `volumes`                                                                                               | Use `container` settings on specialized resources and typed `mounts`; never assume a host path is disposable. Update adapter conformance and fixtures.                                                                                                                                                                                                                                                                    |
| `migrateOn: 'start'` and implicit introspection/template paths                                                                                     | Migrate the effective new target once. For retained owned data explicitly choose a suitable migrator and `history: 'migrator'`. Reject duplicate migration owners; never implicitly migrate borrowed targets. Introspect a disposable target: introspection now rejects retained data that declares a migration.                                                                                                          |
| Binding `timeoutMs`, `stopTimeout`, `ttlSeconds`, second-valued TTL and `seconds` reports                                                          | Use explicit millisecond fields and results per D13. Convert existing seconds by multiplying by 1000, not by renaming alone. Ordinary teardown now honors grace before force.                                                                                                                                                                                                                                             |
| `start(['api'])` exposing `env.api`, `up({ needs })`, `stack.use`, `stop`, callback `run` with `use`                                               | `start({ needs: ['api'] })`, `env.values.api`, `env.get`, `await using` or manual `close()`. `run` receives selected values and context. Review advanced runtime consumers and interruption against R1/R3.                                                                                                                                                                                                                |
| `({ use })`, options requiring `needs`, `testing({ inferNeeds })`, static runner plans                                                             | First argument is bindings only. Use `({}, { get })` for dynamic access, optional `needs` for unsupported signatures, no fixture loaders. Migrate custom runner adapters and explicit pre-acquisition settings under P05.                                                                                                                                                                                                 |
| `defineHttpContract` / `createHttpClient`, `params`, `response`, string-first calls and `raw`                                                      | `http.define` / `http.client`, `input.path`, `responses`, `client.operation.call/result/exchange`; use `http.transport(client)` for arbitrary requests. Only `exchange` may skip request schema validation.                                                                                                                                                                                                               |
| Standalone generated `client.op(input)` returning data, `client.result.op`, `client.raw.op`; project `client.op(input, signal)` returning evidence | Generate one executable contract. Select `.call`, `.result` or `.exchange` intentionally; use structured locations and options. A mechanical rename can change negative-test semantics.                                                                                                                                                                                                                                   |
| Configuration imports generated values or their types; tests reach into generated clients or registries                                            | Keep `source` and a deferred binding in the configuration. Generate the project view and pure contracts. Migrate imports and CI together; no `#project` reservation, old paths, duplicate re-exports or consumer compilation.                                                                                                                                                                                             |
| Extension-based TypeSpec, `descriptor.path`, mixed singular/plural operation selection, implicit POST                                              | Migrate source discriminants and explicit operation lists under the reviewed adapter policy. `{ kind: 'openapi', files: ['main.tsp'] }` becomes `{ kind: 'typespec', entry: 'main.tsp' }`; several `.tsp` files are imported from one entry, and a mix with OpenAPI files becomes two bindings. Prepare descriptors separately. Regenerate from trusted inputs; invalidate old cache entries and review the new manifest. |
| A resource-only filter that checks every source, or a CLI override with an unchanged import pointing elsewhere                                     | Select the required preparation targets, use the matching public entry and compare declarations with runtime resolution. Keep independent projects in distinct roots.                                                                                                                                                                                                                                                     |
| Manual `rpc.bind(method)` and generated `client['pkg.Service'].method`                                                                             | `rpc.bind(method)` still exists. Prefer service descriptors and local aliases with `method.call/result` or `method.open`. Preserve explicit transport security, stream cleanup and advanced descriptor lookup.                                                                                                                                                                                                            |
| `await network()`, `net.survives`, `atOnce`, `SurvivalScenario`, `AtOnceScenario`, `SurvivalReport` / `Fragile`                                    | Acquire a declaration via `open` or the project. Migrate to property-specific checks, `CheckError` and a structured report. Preserve the native assertion and inspect `TinfraError.diagnose` rather than matching message text.                                                                                                                                                                                           |
| What one `net.survives` call covered: lost calls, a retry, two clients at once, small changes                                                      | `check.resilience` with an explicit `retryOnce`, plus `check.idempotency` for two clients and `vary` or `cases` for the data. Moving only to `check.resilience` drops coverage.                                                                                                                                                                                                                                           |
| `net.survives` accepted any crash on a call with a fault                                                                                           | A 500 fails, also when a service failed. Answer 502, 503 or 504 for that, or translate it in `run`. For a delay, set `delayMs` above the time that the application waits.                                                                                                                                                                                                                                                 |
| An error thrown by `run` counted as a refusal                                                                                                      | It fails the check. Catch your domain or SDK error in `run`, return `new Response(null, { status: 409 })` and rethrow the rest. A closed port, `INTERNAL` and a server's `DEADLINE_EXCEEDED` are crashes in gRPC, and a `RESOURCE_EXHAUSTED` without trailers fails the check.                                                                                                                                            |
| A check with nothing to do passed: a sweep without steps, `cases: {}`, a limit below the smallest plan                                             | It ends `incomplete` and names what did not run.                                                                                                                                                                                                                                                                                                                                                                          |
| A document schema that changes its own output, for example one that adds one or turns a number into a string                                       | The insert is refused before writing. Describe the stored document; keep the conversion in the application. Defaults, trimming and coercion to the same type keep working.                                                                                                                                                                                                                                                |
| `expect` checked at different moments                                                                                                              | The owner checks it once before release and includes unused dependencies. A file run directly can fail where `tinfra test`, which sees every file, passes.                                                                                                                                                                                                                                                                |
| An external runner adapter with `outputs()` and `SessionOutputs`                                                                                   | Open `project.runtime.host`, hand its connection to each worker and return it through the runner port. Run `conformance.runner`.                                                                                                                                                                                                                                                                                          |
| `infra.plan` and `tinfra discover` reading types derived from Effect schemas                                                                       | The same values with plain TypeScript types. Annotations that named an `effect` type have to change.                                                                                                                                                                                                                                                                                                                      |
| Relying on a zero exit alone, falsy rejection handling, arbitrary cause strings or serialization of live error objects                             | Separate verified run completion from shutdown. Use a versioned safe diagnostic; migrate reporters and cross-process consumers with the producer.                                                                                                                                                                                                                                                                         |
| Positional `given/run/check/read`, `example`, `variants`, `changes`, `seed`, `tries`, `patience`, `allowCrashes`                                   | Context objects, `verify` vs `read`, `input`, `cases`, explicit `vary: { count, seed }`, `attempts`, `check.eventually` with units, explicit error policy. No hidden resend, mutation or blanket crash exemption.                                                                                                                                                                                                         |
| Bare concrete faults, response-only `retryOnce`, healthy controls for adverse pairs in earlier drafts                                              | Complete selectors with `once` or `always`, narrow the retry attempt and compare actual adverse exposure. Preserve false assertions and fail unexpected crashes independently of projected equality.                                                                                                                                                                                                                      |
| Document `get(collection, filter)`, hexadecimal identity coercion, undeclared collections silently becoming plain                                  | Use `first` for the old first-match intent, `one` for uniqueness, `get` for the exact ID returned by the adapter. Declare all typed collections or explicitly omit the map for dynamic access.                                                                                                                                                                                                                            |
| Keyless `get`, assuming the first hit proves uniqueness, native unchecked `query<T>` assertions                                                    | Use `one` or `find` without a key, `first` only with stable order. Prefer validated SQL when accessing fields; narrow raw values. Native pools remain an explicit choice, not a prerequisite.                                                                                                                                                                                                                             |
| Importing a generated schema during its own bootstrap; assuming every driver offers every method                                                   | Resolve the schema after planning. Regenerate and review drift. Preserve capability evidence through extensions and reassess runtime-only fallbacks and affected driver suites.                                                                                                                                                                                                                                           |
| Test isolation treated as case isolation, observers restricted to one key or an inner join                                                         | Preserve independent whole-table checks or a full per-case baseline. Do not reuse a shared writer group for unrelated cases.                                                                                                                                                                                                                                                                                              |
| Parallel subscription readers, treating a timed-out `next` as cancelled, assumed channel isolation by database                                     | Use successive `receive` calls then one iterator, pass the caller signal, scope channels independently, and handle terminal failures. JSON validation is opt-in.                                                                                                                                                                                                                                                          |
| `ExpressSourceError`, `FastifySourceError`, `FiberSourceError`, `GinSourceError`, `KitError`                                                       | Catch `SourceError` and read `kind`; catch `ProjectError`. `code` keeps its meaning in both, now in snake_case.                                                                                                                                                                                                                                                                                                           |
| `error instanceof HttpStatusError`, `GrpcStatusError.code`, `ComposeError.diagnostics`, codes such as `lock-drift` or `INVALID_OPERATION`          | Use `HttpStatusError.is(error)`, which also works between copies of Tinfra. The gRPC number moves to `status.code`; `diagnostics` becomes `issues`; every code is snake_case: `lock_drift`, `invalid_operation`.                                                                                                                                                                                                          |
| Loose advanced functions such as `runContainerConformance` or `planArtifacts`                                                                      | Call the member of its group: `conformance.container`, `artifacts.plan`. This changes the call, not only the import; see the [inventory](public-inventory.md).                                                                                                                                                                                                                                                            |
| Component authoring imported from `@tinfra/kit`                                                                                                    | Import it from `tinfra/adapters`. Update the Kit README and the scaffolds.                                                                                                                                                                                                                                                                                                                                                |
| `sweep()` with `finish()` from `tinfra/vitest`                                                                                                     | `await check.sweep(async (step) => { ... })` from `tinfra/checks`; delete the call to `finish`.                                                                                                                                                                                                                                                                                                                           |
| `webClient({ driver, model, root })`, repeated discovery driver and `clientScope: 'test'`                                                          | Use `web.bind(driver)` on a compatible endpoint and an optional source. Revisit launch hooks: browser process reuse is worker-local, context isolation remains per `open`. Migrate Kit, CLI scaffolds and standalone consumers.                                                                                                                                                                                           |
| `home.fill('name', value)`, `click('greet')`, `text('greeting')`                                                                                   | Use `home.ui.name.fill(value)`, `home.ui.greet.click()`, `home.ui.greeting.text()`. Declare or verify the control capability, regenerate reviewed models and use `at` after an application-driven transition.                                                                                                                                                                                                             |
| Built-in `native: unknown`, broad generated actions, existing web model manifests and context-only event records                                   | Update driver generics and conformance, remove unnecessary casts, version and regenerate the registered artifacts. Preserve page, frame and hop identity internally; existing request logs alone cannot satisfy typed observation.                                                                                                                                                                                        |
| Treating a browser's 200, proxy 200 or cached reply as proof of a fresh backend write                                                              | Require the appropriate `source`, `networkStatus`, fault and persistence evidence. Observation is additive; it neither grants replay permission nor changes the direct HTTP client's return type.                                                                                                                                                                                                                         |

One canonical target per capability. Migrate handwritten callers, generators, type assertions, fixtures, benchmarks, examples, READMEs and website together with the affected surface in each future phase. Under §21.3, a breaking release before 1.0 requires at least the reviewed minor bump; after 1.0 use SemVer. Include behavioral and inference changes, not just removed lines. Never accept generated API baselines to silence a check. No version bump, publication or collateral edits belong to this planning change.

## Parallel review plan

**Design work only.** The maintainer conceptually approved the A–E recommendations from the review of `06b6487a`, and later R1–R5. Quoted boxes record review work, not production readiness, symbol approval or OpenSpec implementation progress. The eleven implementation phases remain separate and unchecked.

### Coordination

| Review                | Responsible           | Status and handoff                                                                      | Phases               |
| --------------------- | --------------------- | --------------------------------------------------------------------------------------- | -------------------- |
| A · Q04               | Diagnostics reviewer  | Option C and R2 accepted; shared failure evidence with B/C/D remains                    | 4–9, 11              |
| B · Q02, P04–P06      | Execution reviewer    | Recovery, preload, R1 and R3 accepted                                                   | 2–3                  |
| C · Q03               | Evidence reviewer     | Attribution, restoration and R5 accepted                                                | 6–7, 11              |
| D · Q05               | Measurement reviewer  | Budget semantics, R2 and R5 accepted; default values and production measurements remain | 4, 6–7, 11           |
| E · Q01, P01–P03, P11 | API reviewer          | Q01 approved in the inventory; API reports remain                                       | 1–2, 4–5, 8–10       |
| F · Q06               | Distribution reviewer | Release plan approved; upgrade trials remain                                            | 1 and all migrations |
| Integration           | PR editor             | Q01–Q06 reviewed; final reading of the PR remains                                       | 1–11                 |

Reviewers return evidence, a proposed decision, trade-off, consumer example, counterexample, scope and remaining tests. One editor reconciles conflicting outputs and records explicit maintainer decisions, affected deltas, examples, migration and gates together. External experiments are not implementation or release approval.

### First review and evidence delivered

See the approved refinements and [external measurements](#parallel-review-evidence--external-not-acceptance) above. A completed review item may have a pending refinement or production validation.

> - [x] **A1** Inventory error classes, codes, thrown values and report consumers including `Fragile` and typed narrowing.
> - [x] **A2** Compare assertion, invalid setup, cancellation, timeout, lost or partial responses, insufficient evidence and combined cleanup failure.
> - [x] **A3** Compare native debugging with SDK, CLI and serialized output, including sensitive values, hostile objects and truncation.
> - [x] **A4** Classify owned, borrowed and unknown targets by action and authority under §11.
> - [x] **B1 · Q02** Trace direct, managed and third-party runner lifetimes, empty-host readiness, token scope, host loss and failure responses.
> - [x] **B2 · P04** Compare concurrent failure, confirmed rollback, unknown ownership and explicit recovery.
> - [x] **B3 · P05** Separate selection, generation, demand and optional preload across the three runners.
> - [x] **B4 · P06** Identify the owner of client disposal, service shutdown, environment release and interruption.
> - [x] **C1** Review observation windows, frames, hops, source, zero matches and ambiguity.
> - [x] **C2** Compare selectors and trace activation, restoration failure, cancellation and unaffected controls.
> - [x] **C3** Separate Chromium evidence from unproven driver, transport, frame and browser combinations.
> - [x] **D1** Inventory clocks, budgets, candidate counts, editor costs and retained versus transient memory.
> - [x] **D2** Compare cold, warm, small, large and parallel workloads. Do not set default limits from prototypes.
> - [x] **D3** Keep deferred product capabilities out of the default surface.
> - [x] **E1 · Q01** Collect the provisional inventory, reachable types, generators and consumers. The approved result is the [public inventory](public-inventory.md).
> - [x] **E2 · P01** Compare root values, domains, standalone opening and SDK/CLI/Kit parity.
> - [x] **E3 · P02** Contrast evaluation, clean installs and missing dependency diagnostics.
> - [x] **E4 · P03** Check `use`, both `include` forms and disposer inference against ADRs 0012–0013.
> - [x] **E5 · P11** Compare names without promising migrator correctness.
> - [x] **F1 · Q06** Identify affected consumers, policies, preview constraints and differences from the published baseline.
> - [x] **I1 · A–D** Reconcile lost reply, committed state, failed invariant and cleanup in one case. Production topology, authorization and deadline coverage remain separate gates.

### Reserved refinements — investigated and approved

The approved rules and their limits are in [R1–R5](#r1r5--approved-refinements).

> - [x] **R1 · Q02, phases 2–3 · Execution reviewer.** Evaluate local `project.test(vitest)` without requiring `owner: 'local'`. Prove who owns resources; missing managed credentials, bad protocol and host loss must not silently launch another host. Compare all runners and direct invocation.
> - [x] **R2 · Q04/Q05, phases 4, 6–9, 11 · Policy reviewer.** Compare optional, non-bypassable project and target ceilings without repeating configuration per check. Demonstrate precedence, retries, parallel work, replacement, denial and exhaustion with A/D.
> - [x] **R3 · Q02/P06, phases 2–3 · Lifecycle reviewer.** Prove `await using` suffices and manual `close()` remains idempotent on overlap, abort, early return, thrown values, failing disposal and multiple cleanup errors. Coordinate reporting with A.
> - [x] **R4 · Q01, phases 1–2, 4–5, 8–10 · API reviewer.** Classify 657 entry/name pairs and the 73 additional root-reachable declarations by audience and necessity. Reconcile aliases, extension authors and generated consumers; do not simply relocate a large barrel.
> - [x] **R5 · Q03/Q05, phases 6–7, 11 · Proxy reviewer.** Compare direct and proxied HTTP streaming, flow control, SSE, memory and cancellation; challenge per-case isolation, delayed traffic and attribution. Record explicit incompatibilities and restoration outcomes with C/D.

### Integration and handoff

> - [x] **I2 · E + A–D** Complete Q01 using the reviewed findings: the [public inventory](public-inventory.md). All 26 Tinfra imports in the examples of this plan and its deltas resolve in it. Registry changes, ADR review and installed consumers stay in phase 1.
> - [x] **F2 · Q06** Decide release boundaries and removal points: the [release plan](#q06--approved-release-plan). No policy change is needed to publish. Installing, upgrading and regenerating are demonstrated in the trials and in 11.6.
> - [x] **F3 · Q06** Separate guidance from compatibility and stability: a guide, no compatibility layer or migration tool, and 1.0 only after a period without breaking changes.
> - [x] **I3 · F + final Q01** Reconcile migration with the inventory: every withdrawn name has a replacement there, and the table of consumer changes covers behavior. The release plan lists what is unresolved and when it is decided.
> - [ ] **I4 · PR editor** Validate the final consolidation and synchronize this PR description. Obtain separate authorization for implementation, sync, archive and release.

### Index of explicit phase dependencies

The phase contracts below are authoritative. IDs identify dependencies, **not** a list of unapproved decisions or a new execution order. R1–R5 are approved and apply to the phases named in their review items.

| Future implementation phase | Referenced decisions and reviews |
| --------------------------- | -------------------------------- |
| 1 · Public entries          | P01, P02, Q01, Q06               |
| 2 · Composition             | P01, P03–P06, P11                |
| 3 · Shared infrastructure   | P04–P06, Q02                     |
| 4 · HTTP                    | P01, Q01, Q04, Q05               |
| 5 · gRPC                    | Q01, Q04                         |
| 6 · Checks                  | Q03–Q05                          |
| 7 · Concurrency             | Q03–Q05                          |
| 8 · Data access             | P01, Q01, Q04                    |
| 9 · Key-value and messaging | Q01, Q04                         |
| 10 · Browser sessions       | P01, P02, Q01                    |
| 11 · Browser exchanges      | Q03–Q05                          |

## Implementation gates

**The canonical specs are up to date.** [#286](https://github.com/tinfra-dev/tinfra/pull/286) synced 37 finished changes and [#291](https://github.com/tinfra-dev/tinfra/pull/291) the last two requirements. This change modifies both instead of repeating them: "Keep the original error when cleanup also fails" keeps its `AggregateError` and covers several releases, and "Pass only a confirmed Vitest run" becomes "Pass a run only on a confirmed outcome", for every runner. Every `MODIFIED` block was checked again against that text. The eight requirements of `add-on-demand-components` stay out until its phases 6 and 7 are implemented; they do not block phase 1.

Every phase below is **pending**. Obtain explicit authorization before each wave and resolve the blocking P/Q items of its phases first. The [execution plan](execution-plan.md) splits the phases into blocks that run in parallel and stops for review after each wave, an approved exception to the order of `AGENTS.md`. Open each block's PR against the shared redesign branch and run the trials of the [release plan](#q06--approved-release-plan). Existing architecture, dependency, lint, cancellation, ownership, hardening and release policies apply. The plan does not authorize an exception to ADRs 0003–0006, 0012–0013, 0024 or the Tinfra specification. Review an amendment first where required.

For each future phase, run the focused behavior and type cases listed there, `bun run verify:fast` (includes `bun run check:specs`), and applicable §21 gates. If entries, SDKs, CLI, generated imports or declarations change, include `bun run check:api` against reviewed reports and `bun run test:distribution` with installed consumers. Include relevant external integrations via `bun run test:external` only in authorized isolated environments. Report actual commands, results, untested paths and blockers. The checks below are **future acceptance work**, not results of this proposal.

## Phase 1: Establish reviewed public ownership and lazy entry points

**Contracts:** D01; P01–P02, Q01, Q06. No new technology package or implicit installer.

**Tests:** `tests/distribution/{import-graph,cold-import}.ts`, `bundled-sdks.mjs`, clean ESM and type consumers, SDK/Kit/CLI parity and scaffold smoke cases.

- [x] 1.1 Recheck the [public inventory](public-inventory.md) against the then-current API reports and classify what is new. Prove with installed `declaration: true` consumers that the hidden types can be hidden. Resolve the installation policy, overlapping release deltas and registry approval. Automate the inventory check by kind (value, type, group member) with a list of names pending for a later phase, and make it fail when a finished phase leaves one. Remove `effect` from every reachable declaration and make the gate follow types across files.
- [x] 1.2 Move the reviewed entries and all producers/consumers atomically, retaining only lightweight definitions and lazy operational dependencies; update examples, docs, reports and release notes under review.
- [x] 1.3 Run the phase gates. Measure cold import, first use and type resolution separately in clean Node/Bun processes and packed npm/pnpm/Bun consumers, including a deliberately absent optional peer.

## Phase 2: Compose and acquire a typed environment incrementally

**Contracts:** D02–D04 in process, D09, D11–D13; P01, P03–P06 and P11. Apply R1/R3 and review the type inventory. Measure and approve the default cleanup deadline first. No runner transport in the resource engine.

**Tests:** `packages/tinfra/{test,typetest}/runtime`, infrastructure drivers, real PostgreSQL, Compose and workspace lifecycle cases.

- [x] 2.1 Update binding/client ports, reference inference, override safety, scoped values, script handles, manual controls and standalone acquisition with consumer examples. Prove that `with` keeps the options of its binding, and that `expect` runs once per owner before release, covers unused dependencies and skips what was only preloaded. Prove third-party resource conformance without core changes.
- [x] 2.2 Extend one Effect-owned session. Test shared failures and isolated script recovery, two independent ready nodes with a barrier, bounded parallelism, uncertain ownership, late readiness failure and reverse cleanup with secondary errors. Prove concurrent `close` and disposal cannot double-release.
- [x] 2.3 Type-test HTTP/gRPC endpoint filtering, completion lists, extracted factories, multiple clients, aliases, collisions, portless instances, incompatible `with`, typed `listen`, mounts and scope exclusions. Check generic and specialized declarations against the same engine conformance suite. Compare Kit v2 rendering and probes, verify image consent and reject v1 before execution or writes.
- [x] 2.4 Exercise simultaneous acquisitions, fresh targets, template and copy counts, persistent and ambiguous states, a non-idempotent migration, explicit jobs, cancelled preparation, introspection including check mode and borrowed replacements. Test storage inferred from mounts and `data: 'new'`, `data: 'retained'` and an absent declaration on an adapter. Prove that introspecting retained or uncertain data with a migration, with and without `history: 'migrator'` and `--check`, starts no command. Verify invocations against actual database identities, not log counts alone.
- [x] 2.5 Verify all/any, early and stale logs, health checks, unsupported probes, cancellation and nested deadlines. Observe graceful and forced stops and unit conversion (including zero and subsecond values) with Docker CLI, Docker API and Testcontainers. Audit public duration fields for accidental second-based behavior.
- [x] 2.6 Run the phase gates, including one Compose project/connection across extensions, isolation propagation, `fresh`, `keep`, SIGINT/SIGTERM behavior and cancellation during Docker startup.

## Phase 3: Share only infrastructure across workers

**Contracts:** D03–D04; P04–P06, Q02. Keep one implementation for all three runners.

**Tests:** `tests/projects`, `packages/tinfra/test/project`, runtime execution and typetests. Two concurrent workers per supported runner, not only local doubles.

- [x] 3.1 Connect the run-local transport and runner port, re-import configuration in workers and isolate session values, test calls, database forks, service dependents and proxy controllers. Prove that malformed requests, expired tokens and child processes cannot obtain unauthorized outputs.
- [x] 3.2 Implement selection through original callback signatures, explicit `needs` and dynamic `get`. Cover imported callbacks, aliases, empty callbacks, opaque signatures, options without needs, filters, skip/only, direct registration and native runner configuration. Retire only the superseded selection machinery and migrate documentation. Run the `expect` cases on a file run directly, with two files under `tinfra test` and with a failed test.
- [x] 3.3 Run the phase gates. Demonstrate one server/template, independent private copies, a disappearing waiter, global cancellation, cold and preloaded startup, host death and recovery without deleting another run's resources. Repeat critical Vitest regressions on the integrated runner; the independent defect must not wait for this phase.
- [x] 3.4 Prove consumer-relative endpoint resolution and separation of data and control routes for D10. Exercise unsupported engines, no route, loopback-only applications, TLS and unauthorized routes. A bridged consumer fails with `unreachable_address`. The full fault matrix is a separate release gate in phase 6.
- [x] 3.5 Publish `conformance.runner` and pass it with the three built-in adapters and one written outside the repository against the packed packages, both directly and with two workers that share a `project.runtime.host`.

## Phase 4: Unify HTTP contracts and generated consumers

**Contracts:** D05–D06, D23 and resolved P10; apply P01, Q04–Q05, the final Q01 inventory and required ADR reviews. Runtime operations, transport escape and generated artifact semantics change together.

**Tests:** `packages/tinfra/{test,typetest}/protocols`, `packages/tinfra/test/project/generation`, `tests/http`, `tests/generation`, OpenAPI consumer, HTTP and Go checkout examples.

- [x] 4.1 Define and merge executable contracts, expose operation-first clients and scoped views, replace generated facades and migrate callers, fixtures, docs and reports together.
- [x] 4.2 Cover status-specific narrowing, duplicate IDs, optional/transformed schemas, 204, malformed JSON with a valid key, bounded evidence, credentials, wrong origins and cancellation. Type-test all three input arities, invalid inputs, literal and widened bypass flags and variables; preserve wire safety.
- [x] 4.3 Replace two-stage config fixtures with unchanged final configs. Exercise clean generation, deletion, stale incompatible outputs, overrides, unrelated bindings, missing source and ownership refusal through SDK/CLI, `--check`, ordinary tests and `test --generate`. Remove temporary config rewrites. Verify declarations and runtime agree after regeneration.
- [x] 4.4 Prove one project view with orders, accounts, a database and named clients. Exercise both generation orders, competing writers, absent or broken siblings, full rebuild, `--only`, direct contracts without services, two projects sharing `api` and actual editor completions before and after regeneration. Keep the test and configuration unchanged.
- [x] 4.5 Verify discovery parity, adapter conformance and limitations, transformations with provenance, transitive reference changes (including the eleven cache cases), ownership and stale cache rejection. Cover the `typespec` source: a compile error, a missing compiler, an entry with several imported modules, a changed import, cancellation, the 60 second limit and the message for the old form. Test both CI policies, mismatched aliases, root changes, SDK reuse and fresh workers under watch. Include Node, Bun, Vitest, Bundler and NodeNext without custom loaders or an extra consumer tsconfig.
- [x] 4.6 Run the phase gates. Measure large-contract type checking, completions, cold import and first-client startup before freezing signatures.

## Phase 5: Use the same descriptor-driven gRPC surface everywhere

**Contracts:** D05–D06, D23 and resolved P10; Q01 and Q04. Service aliases and status evidence must preserve actual Protobuf identities.

**Tests:** RPC client/server and descriptor-generation tests, installed consumer typetests, unary and all three streaming modes.

- [x] 5.1 Wire service descriptors, generated codecs and managed factories to the same runtime; migrate examples and reports. Repeat the clean-checkout and regeneration gates with an existing descriptor set and no generated modules. Retain TLS, explicit local insecurity, Unix sockets and server handlers.
- [x] 5.2 Run generated ESM with no consumer transpilation. Check every transitive import and declaration, including enums, all four method kinds, invalid inputs, alternate roots and an unrelated missing HTTP source. Prove installed CLI/SDK parity and automatic selection through all three runners.
- [x] 5.3 Run the phase gates with 64-bit, presence, oneof, status-with-invalid-bytes, half-close, terminal trailers, unread cancellation, early exit from a loop, a server that sends `CANCELLED` before and after the caller cancels, an expired deadline, a server's own `DEADLINE_EXCEEDED`, on Node and Bun, with the evidence naming who ended each call, a server that counts its work while a reply over 4 MiB (unary, streamed and compressed), a request over the limit and a quota before and after headers end as `RESOURCE_EXHAUSTED`, with trailers only when the server sent them, simultaneous tests and no late rejections or cross-test channel closure.

## Phase 6: Observe repeated actions and directed failures

**Contracts:** D07–D08 and P07–P08. Verify Q03–Q05 diagnostics, redaction and authorization. Apply R2 and R5; measure and approve their default values before dependent behavior. Prove `when` with faults that act before forwarding, bodies larger than its copy, reused routes and refused upgrades.

**Tests:** `packages/tinfra/test/protocols/network`, matching typetests, `examples/go-checkout` and controllable local HTTP endpoints.

- [x] 6.1 Expose the common context, idempotency, eventual assertions and reusable faults. Implement the outcome classification once and run every check through it: a thrown bug, a domain error turned into a 409, a foreign `response` object, a schema failure, every non-OK gRPC status, own and server deadlines, own and server cancellation, a closed port, a dropped connection and a reply over the client's limit, which never passes nor counts as a refusal, with or without a replay or a fault, on Node and Bun. Cover synchronous and asynchronous false, thrown/rejected assertions, void success, sampled stability reset, late results and deadlines. Prove atomic `once`, sustained `always`, reuse, probe isolation, bounded teardown, unmatched targets and incompatible adapters.
- [x] 6.2 Move `sweep` to `check.sweep` in the three runners. Cover every step passing, one and several failures, no steps (`incomplete`), a step that nobody awaited, and a body that throws outside a step.
- [x] 6.3 Migrate `survives` consumers to explicit properties and budgets. Prove targeted 201 suppression, first 502, one pre-retry invoice/no order and same-key recovery. Validate D16 across multiple cases on the same test copy: prior rows survive, unlinked invoices, extra orders, unexpected keys, changed or deleted rows and wrong IDs fail. Keep late-call, no-reply, cancellation and invalid-test controls. Prove that a 500 fails with and without a fault in the sequential, concurrent and replay modes; that a short delay does not hide an unrelated 500 or 503; that a 504 passes only while the delay holds the call; that a fault answering 200 excuses nothing; that two 502 with one fault fail; that the report names each excused answer; that two concurrent submissions with a 201, a 502 or 503 and one fault are `incomplete`, whether the fault or an independent bug caused it, and that the same pair passes when both answer and fails with a 500, two crashes or a false `verify`; that the sequential mode still attributes the fault; and that an invalid reference reports `scenario_failed`. Check limits below the smallest plan and `cases: {}`. Migrate one `net.survives` test to the full set of checks without losing coverage.
- [x] 6.4 Test the retry predicate against typed statuses, per-call timeouts, refused and lost connections, DNS, cancellation, deadline exhaustion and unclassified `TypeError`. Prove that a replay clears `connection_refused` but never a `connection_lost` that no fault cut itself, nor a gRPC `UNAVAILABLE` that no fault explains. Verify observation order, one replay at most, terminal no-response history and no fabricated `verify` input.
- [x] 6.5 Run the **same unmodified resilience test** for all four D10 process/container combinations, with actual overlapping fault injections on two workers and a clean control in every cell. Require evidence of upstream 201, lost reply, intermediate rows, same-key recovery, isolation, cancellation and cleanup. Unsupported or unexecuted cells remain blockers.
- [ ] 6.6 Run the phase gates with explicit input variation after the planned faults, faults on a call that a change reveals, the final control of the original case with and without budget, a cause with a secret, a `toString` that throws or a null prototype in the CLI with and without `--verbose`, deterministic candidate order, interrupted exploration accounting, permission denial before action, unsafe throwables, duplicate SDKs, redacted worker reports and failed restoration. Update examples and documentation with the supported scope only.

## Phase 7: Compare concurrent operations under recorded conditions

**Contracts:** D07–D08 and approved P09, subject to remaining Q03–Q05 validation. No automatic whole-check nesting or deterministic scheduler.

**Tests:** `packages/tinfra/test/protocols/checks/pairs`, pair type cases, real Go conflict and local two-member controls.

- [x] 7.1 Migrate pair comparisons to named outcomes and explicit reads; reject invalid pairs, opaque responses and unstable references with `scenario_failed`, and distinguish invalid controls from violations and insufficient evidence. An empty observed collection can be the counterexample, not a setup error.
- [x] 7.2 Sample both orders twice under the same plan as the pairs. Test known bad and protected implementations, 500 versus 409 with identical acceptance and state, interrupted error bodies, serial crashes, a bug that throws only under concurrency, gRPC refusals and crashes, a forced shutdown with the same verdict on Node and Bun, a 502 caused by a lost reply, a write whose gRPC reply exceeds the client's limit, no hidden replay, unstable latency and ambiguous one-shot targets, deadlines and cancellation on each runner. Document only measured guarantees.
- [x] 7.3 Run the phase gates and packed-consumer, generated-client, example and compatibility checks. Review remaining breaking changes, budgets and unverified paths with the maintainer; no implicit approval to release.

## Phase 8: Read and prepare real rows and documents

**Contracts:** D14–D16, subject to P01/Q01 owners, Q04 diagnostics and review against ADRs 0013/0020. Resolve live schema ownership separately; P10 does not fold introspection into static generation.

**Tests:** `packages/tinfra/{test,typetest}/runtime`, infrastructure driver suites, CLI/SDK consumers, `examples/{database,mysql,go-checkout}` and MongoDB integrations.

- [x] 8.1 Exercise scalar, composite and absent keys, deterministic order, zero/one/many rows, dynamic misuse, schema drift and inserts including defaults and constraints through PostgreSQL, MySQL and a non-SQL implementation. Check the D16 single-test example and repeat/conflict sequence using the actual private copy.
- [x] 8.2 Validate the four SQL forms, absent catalog, named versus unknown rows, mismatched drivers, hostile parameter values, generated and erased types, transformed results, zero returned versus affected rows, cancellation and closure. Prove schema bootstrap, regeneration, alternate roots and no-write checks from clean consumers.
- [x] 8.3 Prove strict versus dynamic collections, schemas with defaults, trimming and dates that store and read the same value, schemas that change their own output and are refused with nothing written, one validation per read, names typed as a union, generated ID retention, `ObjectId` versus equal-looking string, safe filters, payload validation and third-party conformance against real MongoDB and an independent driver. Check lazy imports and no implicit data clients on borrowed targets.
- [x] 8.4 Run phase gates with completion and negative type cases, consumer migrations, generated schemas, verified API reports, guides and examples. Ensure no additional connection or schema introspection is needed solely for an SQL tag.

## Phase 9: Observe key-value state and messages safely

**Contracts:** D13 and D17; Q01/Q04 for exported declarations and diagnostics. Reconcile `keyvalue-client-keys-ttl-database` and `reuse-database-connections` against the then-current canonical blocks without reintroducing seconds.

**Tests:** Key-value conformance and real Redis, Valkey and Dragonfly, an implementation without Pub/Sub, controllable delivery barriers and test cancellation across supported runners.

- [x] 9.1 Check TTL precision, bounded scans, logical database leases, channel isolation, confirmed subscription, patterns, overflow, disconnection and disposal. Validate capability inference on supported and unsupported clients.
- [x] 9.2 Race timeout, delivery and abort on either side of handoff, including a queued item, an already aborted signal and an asynchronous decoder. Assert reason, preserved head, FIFO transfer to iteration, exclusive consumption, terminal validation failures, early exit and no abandoned readers, timers or listeners.
- [x] 9.3 Run phase gates, type-test raw and transformed messages through both consumption modes, prove no cross-test leakage, update examples, API reports and guidance, and report untested paths before review.

## Phase 10: Bind and navigate web sessions

**Contracts:** D18–D19, P01/P02 and Q01. Reconcile ADR 0014, `bundle-adapters-and-provision-chromium`, `consolidate-product-workspaces` and the approved public entry inventory first.

**Tests:** Web driver lifecycle, `packages/tinfra/{test,typetest}/protocols/clients`, installed web consumers, discovery, Kit and the Next.js, React Router and observed SSR examples.

- [x] 10.1 Validate worker-local lazy launch, test and context isolation, native page inference and erasure, `goto` versus `at`, SPA transitions, incompatible overrides, cancellation, partial setup, failed tests and third-party driver conformance.
- [x] 10.2 Type-test model-free and generated use, controls, explicit markers, route parameters (missing, misspelled, extra, and page names typed as a union, with completion still offering the names), label-only inputs, hydration, stale views, time budgets and ambiguity. Migrate readers, generator version, registry, examples, docs and scaffolds together. Exercise consent, offline checks, clean bootstrap and saved-artifact corruption.
- [x] 10.3 Run phase gates including the repository's real-browser and installed consumer checks; validate both built-in drivers with supported configurations before advertising capabilities.

## Phase 11: Observe browser exchanges without sending them

**Contracts:** D20–D22, Q03–Q05. Prove capture and classification before enabling full observation. No cross-worker memory protocol is authorized.

**Tests:** Controlled local origins, driver conformance, HTTP contract validation, browser type consumers, checks, infrastructure and diagnostics under the supported runners.

- [x] 11.1 Exercise single and named results on one click with independent status maps, reverse completion, independent origin ledger, zero unintended calls, missing and duplicate matches, pre-existing and late requests, redirects, cancellation, aborted validation and deadlines.
- [x] 11.2 Compare the page, browser events, eligible proxy and origin for identical requests, concurrent tabs, rotated sockets, HTTP/2, TLS, CORS, cache and revalidation, worker replies and cross-origin frames. Prove `source`/`networkStatus` narrowing, including unknown metadata, no invented Fetch response and no server-side attribution. Run the separate Billing fault and D16 assertions.
- [x] 11.3 Validate Puppeteer CDP/BiDi coexistence under load, disconnect and cleanup, then Firefox and WebKit capabilities independently. Include missing redirect events, compressed and cut bodies, large uploads, unsupported streams and actual cold installs. No implicit transport fallback.
- [x] 11.4 Measure reservations and high-water usage across concurrent tests per worker, including transient SDK/decoder allocations, which are documented rather than capped, and evidence release. Keep capture unsupported where a body cannot be bounded during collection. Run secret-canary, diagnostic and artifact-retention tests including failure paths.
- [x] 11.5 Run phase gates, browser integrations, reviewed API reports and distribution checks, publish only verified support in examples and documentation, and report remaining gaps before a release decision.

  Known limits of 11.1–11.5: requests of cross-origin iframes and of workers are not attributed, redirects carry no bodies, a map takes no `capture`, multipart bodies have no test, and process memory goes well above the reserved bytes (usually 88–180 MiB, 390 MiB at most in our runs). Firefox and WebKit give metadata only.

- [ ] 11.6 Finish the migration guide by upgrading the trial projects from 0.11 with it. Confirm that no inventory name is pending, and rewrite the website guide to concurrent operations, which uses `throw` as a refusal. Cover a clean installation, an upgrade, code generated by 0.11 that stops with the command to run, regeneration and `--check`. Request authorization to merge the shared branch and publish 0.12.
