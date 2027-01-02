---
title: Diagnose a failed run
seoTitle: 'Troubleshoot failed test runs and error messages | Tinfra'
description: Find the cause of a failed tinfra run from the error text it printed.
group: Reference
order: 530
---

First, narrow the failure to one file and print the stack:

```sh title="Terminal"
npx tinfra --verbose test path/to/file.test.ts
```

Then find your error text below. Read the first error and any cleanup error separately: a cleanup error matters, but it may not be why the test failed. Remove environment values, request headers and application logs before you share output.

## Configuration and runner

### Cannot resolve entry module tinfra.config.ts

There is no `tinfra.config.ts` in the current directory. Change to the directory that contains it, or create one with [`tinfra add`](/reference/cli#add).

### Cannot load tinfra.config.ts: it failed while it was evaluated

The configuration has a syntax error, imports something that does not exist or throws. The `caused by:` line says which kind of error it is and where, as in `ReferenceError at tinfra.config.ts:3:16`. Its message is not printed, because it can hold a secret. To read it, run `node -e "import('./tinfra.config.ts')"`, which prints it whole.

### Failed to resolve "tinfra"

The full message says `This package is ESM only but it was tried to load by require`, which means that the package containing `tinfra.config.ts` is not an ES module. Run `npm pkg set type=module` there and run the test again.

### config must export or return an object

`tinfra.config.ts` has no default export. Export the project with `export default`.

### Cannot find package 'vitest'

The path in the message points into an npm or Bun cache: the command downloaded `@tinfra/cli` there, where it cannot see your `vitest`. Install both in the project, then run the tests again:

```sh title="Terminal"
npm install --save-dev @tinfra/cli vitest@5
```

The `node:test` runner does not need Vitest.

### `tinfra test` started this process but its test runner got no connection to the run host

Tinfra stops here so that it does not start the same resources a second time. Check that the adapter the test file imports matches `--runner`, and that `tinfra` and `@tinfra/cli` have the same version. You get the same error when a test inside `tinfra test` starts a test runner directly, such as `node --test`.

### Bun is required to run tests with --runner=bun:test

No `bun` is on `PATH`. Install Bun, or switch the tests to the Vitest or `node:test` adapter and use `--runner=vitest` or `--runner=node:test`.

### Unknown option

`Unknown option --x` or a bare `Usage: tinfra …` means the command does not accept that argument. Compare it with the [CLI reference](/reference/cli).

## Bindings

### Unknown binding

`Unknown binding "api"` means no binding has that name. Check the spelling in the test callback and in `--only`, and check which `tinfra.config.ts` was loaded.

### The host does not serve

The message is `The host does not serve: <names>; add them to its names`. A test needs a binding that `--only` left out. Add the listed names to `--only`, or run only the files that don't need them.

### Resource dependency cycle

`Resource dependency cycle: a -> b -> a` shows the loop of `ref` edges. Break it by moving what both bindings need into a separate binding. Adding a delay does not help.

### A callback does not receive a binding

A test receives only what its callback destructures or lists in `needs`. A service that reads a database URL does not give the database to the test; ask for the database too if the test needs it.

An error that says "its first parameter does not say which bindings it asks for" (code `needs_required`) means Tinfra could not read the names from the callback. Destructure the names in its first argument, or pass `{ needs: ['api'] }`. See [how a test says what it uses](/guides/projects#how-a-test-says-what-it-uses).

## Startup

First determine whether the process exited or is running but never became ready, because the two have different causes. A running container is not proof of readiness.

### Missing executables

The lines below this message name the binding and the program. Install the program, or fix the service's `PATH`. [`tinfra doctor`](/reference/cli#doctor) runs the same check without starting anything.

### Service exited

`Resource api failed during ready` followed by `caused by: Service exited (code 1, signal null)` means the process ended before it became ready. Start with its own output, printed above the error, then check the command, working directory and required environment.

### was not ready within

`"api" was not ready within 2000 ms (…)` means the process is running but the readiness check never passed. The end of the line shows the last result of the check:

| Text                              | Check                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------- |
| `(last: tcp ECONNREFUSED)`        | Does it read the variable named in `listen`, such as `listen: { env: 'PORT' }`? |
| `(last: http /nope returned 404)` | Is the health path right, and does it answer without login?                     |
| `(http: no ready marker)`         | The service has no `port` setting and never printed `TINFRA_READY <url>`        |

Raise `ready.timeoutMs` only if the service is slow to start; a longer timeout does not fix a wrong port or path.

### The first test times out while a resource starts

A test that times out while it is the first to use a resource, while later tests pass, usually means that the resource took longer to start than the limit of the test. The start happens inside the test that first asks for it.

`tinfra test` and `testProjects` give a Vitest or Bun test 60 seconds when your project sets no limit. `node:test` sets no limit. `Test timed out in 5000ms` means that the run used another limit:

- You ran `vitest` or `bun test` yourself. The runner's own 5 seconds apply.
- Your Vitest config has `test.projects`. Tinfra cannot set a default inside each project, so Vitest's 5 seconds apply. Set `testTimeout` in your projects.
- Your project or your test sets that limit. Tinfra never replaces it.

With `fresh: 'test'`, every test starts its own copy, so any of them can time out.

Give every affected test a limit that covers a cold start. For Vitest, set `test.testTimeout` in `vitest.config.ts`. For Bun, call `setDefaultTimeout(60_000)` in a preload. For one test, in either, pass `{ timeout: 60_000 }` before the callback. Pull large images before the run.

### Could not start the container reaper

Docker is not reachable, and the last `caused by:` line says why, for example `failed to connect to the docker API at unix:///…`. Check `docker info`. For Compose, also check `docker compose version` and that the image is available.

### No container platform is available

A `container`, database or cache resource is declared without the Docker plugin. Add the plugin with `tinfra.use(docker())`.

For SSH workspaces, check the host alias and remote Docker access as the same user that runs the test. A remote container cannot reach a service on your laptop at its own `localhost`.

## Responses

### HTTP request failed with status

An `HttpStatusError` means that an operation, such as `client.getUser.call`, received a non-success status. If the failure is the expected behavior, assert on it with `client.getUser.result`.

### HTTP response did not match its declared schema

This is an `HttpValidationError`. Compare the status, content type and body with the operation in the contract, then fix whichever is wrong, the service or the contract; don't cast the response. `HTTP response was not valid JSON` comes from the same check, one step earlier.

For gRPC failures, check the method descriptor, endpoint, transport credentials and deadline.

## Generated files

### Generated files are out of date

`tinfra generate --check` or `tinfra test` found files that differ from their source; `test` says `missing or out of date`. Run `tinfra generate`, review the diff and commit it. Use the same source inputs and options as before, so that the diff shows only real changes.

### is out of date. Run tinfra introspect

The database catalog differs from the generated `schema.ts`; the error lists the differences. Check which migrations ran before you regenerate, then run `tinfra introspect <name>` and review the column types.

### Refusing to overwrite

`Refusing to overwrite docs/api.json: it was not generated by tinfra` means that a handwritten or edited file is where a generated one goes. Move that file, or change the output path.

### Expected one mounted POST

The Express source defaults to `method: 'POST'`. Set the route's actual method in `operation`. See [Generate a contract](/guides/generation#declare-the-source).

For server-rendered pages, a saved observation is evidence from a single run. A stale fixture does not prove that a page is still reachable.

## After the tests

### was expected to be used during the session

A binding with `expect` was never used during the run, usually because the redirect to a simulator stopped working. See [Fail the run when a simulator was not used](/guides/projects#optional-fail-the-run-when-a-simulator-was-not-used).

### No container platform is registered

`tinfra clean` needs `tinfra.use(docker())` in the project. To remove leftover containers on a remote host, run the cleanup on that host.

### A test passes alone but fails in the suite

Look for shared session values, a database without isolation and hard-coded ports, all of which let tests affect each other. Make mutable values `test`-scoped, or allocate unique keys and dispose of them. Session values are not singletons across worker processes. Never run destructive cleanup against a borrowed database without first identifying what the test owns.

## Reproduce a CI failure

1. Pin the runtime and install from the lockfile. In a Tinfra checkout, build before you run the CLI.
2. Provide only what the tests need, such as a browser or a Docker daemon, with isolated services and test credentials.
3. Run `generate`, `compose` or `introspect` with `--check` and the same inputs as in development.
4. Run `tinfra test` with the same runner as CI, and keep the diagnostics even if cleanup also fails; [`--logs`](/reference/cli#test) saves them.
5. After an interrupted run, identify leftover resources before you run [`tinfra clean`](/reference/cli#clean).
