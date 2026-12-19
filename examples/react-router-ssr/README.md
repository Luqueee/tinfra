# React Router server rendering

This standalone React Router Framework 7.14.2 example renders a fresh ID from a server loader and an initial greeting, then hydrates a name input and greeting button. Tinfra discovers static routes and, with explicit interactive consent, observes semantic locators. Tinfra starts the application's npm script and injects a test-scoped browser client; tests use `site.client`, not generated imports. The binding and model are named `routerSite` so their generated type registration does not collide with the Next.js example's `site`.

## Install and run

Use Node.js 24 or Node.js 26 or newer (Vitest 5.1.2 does not support Node 25), npm, Bun 1.5.0, Go 1.27 or newer, and a platform supported by React Router 7.14.2 and Playwright's Chromium. The Tinfra packages in this checkout are version `0.0.0`; build and pack them using the distribution smoke tooling. From the repository root, choose new, empty absolute paths for the artifacts and isolated consumer:

```sh
export PACK_DIR=/absolute/path/to/packed-tinfra-artifacts
export EXAMPLE_DIR=/absolute/path/to/a/new/react-router-ssr-consumer
mkdir -p "$PACK_DIR" "$EXAMPLE_DIR"
bun install --frozen-lockfile
bun run build:clean
bun tooling/distribution/src/consumer/smoke.ts "$PACK_DIR"
PLATFORM="$(node -p "process.platform + '-' + process.arch")"
tar -C examples/react-router-ssr --exclude=node_modules --exclude=.react-router --exclude=build --exclude=.tinfra -cf - . | tar -C "$EXAMPLE_DIR" -xf -
cd "$EXAMPLE_DIR"
npm install --ignore-scripts --no-audit --no-fund "$PACK_DIR"/tinfra-*.tgz "$PACK_DIR/discovery-go-$PLATFORM-0.0.0.tgz"
npx playwright-core install chromium
npx tinfra test --generate home.test.ts
npx tinfra test home.test.ts
```

Typecheck after generation with the example's strict compiler options. The command discovers TypeScript and TSX files throughout the example, excluding installed dependencies and generated output:

```sh
npm run typecheck
```

The smoke command also runs distribution consumer checks and packs both supported Go analyzer platforms; the install selects only the current platform's analyzer. Analyzer artifacts are currently available for `linux-x64` and `darwin-arm64`; other platforms cannot use these instructions unchanged. Install all non-platform Tinfra tarballs together so the CLI and transitive workspace packages resolve to local artifacts, not registry copies. Check `package-lock.json` for local `file:` resolutions for the Tinfra packages and `npm ls` for the installed dependency tree. `@tinfra/kit` is a transitive CLI dependency, not an application or configuration dependency. The Playwright peer and Chromium are explicit prerequisites; the driver does not download the browser. Playwright may require additional operating-system libraries.

`tinfra test --generate` asks for explicit terminal consent before starting the configured application and a dedicated observation browser. It then writes the generated model and ownership manifest before acquiring test resources. Read the notice before deciding: normal JavaScript and browser requests of any method, including third-party requests, can cause effects or disclose data; the service inherits the terminal's environment and credentials. Visible names and URL paths may be sensitive. Tinfra does not sandbox the app or contain network traffic. It does not automatically click, fill or submit controls. Declining consent starts neither the app nor browser; unattended observation fails closed without an existing approved policy. Do not edit generated files. Use `tinfra test`, not plain Vitest, to acquire and release the service and test-scoped client.

`home.types.ts` checks that declared identifiers typecheck without importing generated artifacts. To verify undeclared identifiers externally, add this temporary file and run the compiler; it must report errors for both calls:

```sh
cat > tinfra-negative.ts <<'EOF'
import type { WebClient, WebModels } from 'tinfra';
export async function rejectsUndeclared(client: WebClient<WebModels['routerSite']>) {
  const home = await client.open('page-root');
  await home.text('undeclared');
  await client.open('undeclared');
}
EOF
if npm run typecheck; then
  rm tinfra-negative.ts
  echo "Expected undeclared identifiers to fail typechecking" >&2
  exit 1
fi
rm tinfra-negative.ts
```

To check removed identifiers, remove the corresponding element from the application in an isolated consumer, perform another consented live generation, and typecheck the existing reference. Restore the application and regenerate afterward. A removed identifier must fail typechecking; do not edit the generated model.

In the repository, after `bun install --frozen-lockfile`, prepare a missing example `node_modules` with `bun tooling/distribution/src/consumer/prepare-example.ts <absolute-node-path> <absolute-npm-cli.js-path>`. Supply the actual npm CLI JavaScript path, not an npm shell wrapper. The helper installs external dependencies from this example's frozen `external/package-lock.json` with lifecycle scripts disabled and links the current workspace packages. It refuses to replace an existing `node_modules`. This standalone example's external npm lock is a specifically approved exception to the repository's single workspace lock; it does not change the workspace lock policy. The helper was tested on Linux; Windows and macOS have not been tested. A forcibly terminated helper may leave an isolated partial installation; do not remove it until its npm child has exited.

Then `bun run lint`, `bun run typecheck`, and `bun run verify:fast` build the packages, generate the Next.js model and restore this example's saved historical observation before type-aware checks. The root typecheck checks this example separately with the same strict settings to avoid mixing incompatible framework dependency versions; root Oxlint still checks its files with type-aware rules. Restoration creates files only in a missing model directory, never replaces an existing directory, and validates ownership, hashes and current static route evidence with Tinfra's local checks. An existing incomplete, modified or incompatible model fails instead of being overwritten. `tinfra generate --check` remains offline, does not mutate artifacts, and reports live evidence as unknown. Ordinary tests can reuse intact saved observation with a warning that live state was not checked.

The `dev` script fixes the server to `127.0.0.1:3101`, and the Tinfra service declares that same port. If it is occupied, startup fails instead of intentionally reusing that server. The default CLI error is generic (`Resource routerSite failed during acquire`); run `npx tinfra --verbose test home.test.ts` to see the underlying conflict. Free the port before running the test. The pre-start check cannot reserve the port: another process could bind it between the check and startup. Tinfra stops the process it started when the session ends; it does not stop an existing listener.

## Evidence and limits

Static discovery is not a crawl and does not establish runtime reachability. Observation records semantic facts and provenance for that run and context, not complete coverage, future reachability, expectations or guarantees of locator uniqueness in other states. The tests inspect two raw SSR responses for fresh IDs and initial content, then exercise the hydrated greeting, blank names and page isolation through the injected client. The browser request log cannot observe requests made by the server while rendering SSR. This example does not verify server-side network traffic or other browsers, framework versions, or platforms.
