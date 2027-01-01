# External project tooling

Run `bun run build` and then `bun run test:external -- externalExpress`. This requires Docker at `/var/run/docker.sock`, the `node:24.21.0-bookworm` and `oven/bun:1.5.0` images, and network access to public GitHub and the package registry. The runner installs Tinfra's locked dependencies without scripts; upstream provisioning commands are not supported. It disconnects the container network before generation, strict type checking and the project test.

For the public Go end-to-end case, run `bun run test:external -- externalFiber` after building Tinfra. The runner clones the pinned public commit without credentials, builds the upstream service offline, and starts it only for the project test.

For the public Fastify case, run `bun run test:external -- externalFastify`. It pins `fastify/benchmarks` and starts its `benchmarks/fastify.cjs` against Tinfra's own locked `fastify`, because upstream dependencies are not installed.

For the public Gin case, run `bun run test:external -- externalGin`. It pins `gin-gonic/examples` and builds its `basic` package (`goPackage` in `case.json`; the module lock is the repository root's), then calls it through generated clients: a read, a basic-auth write and the read again.

Go provisioning requires the `golang:1.26.0-bookworm` image, a local Go installation and a pre-populated download cache for Tinfra's analyzer dependencies. The runner copies the image's compiler and only analyzer cache entries named by its `go.sum`. It downloads the public project's locked Go modules only from `proxy.golang.org`, rejects changes to its module locks, then disconnects the network before building the analyzer and, for end-to-end cases, the upstream service, generating clients and strict type checking. Generation-only cases never start the service. Go verifies downloaded modules against the locks; no upstream provisioning commands are executed.

Results and the hash of the generated contract (`.tinfra/contracts/<name>.mjs` and `.d.mts`) are saved under `build/external-results/`. The reported Tinfra revision is HEAD; the dirty flag indicates whether the checkout differs from it, including untracked files. Built files are taken from the working tree. Containers have no workspace, credentials or Docker socket mounts; this runner executes public upstream code and is not a security boundary against a container-runtime escape.

In `result.json`, `generationDurationMs` measures the first explicit `tinfra generate` in milliseconds, excluding preparation and tests. It is recorded even if generation fails and is absent if generation was not reached.

## Manual GitHub Actions run

Once the manual workflow is on the default branch, open **Actions**, select the external workflow, and choose **Run workflow** and a branch. It runs only on dispatch, in one standard GitHub-hosted Ubuntu job with a 15-minute timeout; it has no scheduled or pull-request trigger. Express, Fiber, Fastify and Gin run as separate steps after preparation, so a failed Express case does not skip the others. The job fails if either case fails.

The run uploads only the available contract (`.mjs` and `.d.mts`) and `result.json` files from `build/external-results/<case>/<timestamp>-<uuid>/`, including on failure, with one-day retention. Find them under **Artifacts** on the workflow run page; a failure before a file is generated leaves it unavailable. Cancellation need not upload artifacts.

Standard GitHub-hosted compute is free for public repositories; this does not imply unlimited artifact storage. Private repositories have plan-dependent included compute and storage quotas and may incur charges or be limited when those are exhausted. See [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage) and [runner specifications](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

To reproduce on a Linux host from the repository root, install Bun 1.5.0 and Go 1.26.0, and provide Docker with access to `/var/run/docker.sock` and the three images described above. With public network access, run:

```sh
bun install --frozen-lockfile --ignore-scripts
(cd packages/tinfra/analyzer && env -u GOPATH -u GOMODCACHE GOTOOLCHAIN=local go mod download)
bun run build
bun run test:external -- externalExpress
bun run test:external -- externalFiber
bun run test:external -- externalFastify
bun run test:external -- externalGin
```

Run each case separately even if another fails. The Go download must use the same `HOME` and Go configuration as the runner: staging invokes `go env GOMODCACHE` with `PATH`, `HOME`, and `GOTOOLCHAIN=local`, not inherited `GOPATH` or `GOMODCACHE`. The default cache is `$HOME/go/pkg/mod`; staging copies locked analyzer entries from its `cache/download` directory. Local results and any failure report appear in the same `build/external-results/` paths.
