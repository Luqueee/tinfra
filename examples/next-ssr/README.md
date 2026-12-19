# Next.js server rendering

This standalone Next.js 15.5.9 App Router example renders a fresh ID and an initial greeting on the server, then hydrates a name input and greeting button. Its reviewed `web-contract.json` declares the page and semantic locators. Tinfra starts the application's npm script and injects a test-scoped browser client; tests use `site.client`, not generated imports.

## Install and run

Use Node.js 24 or Node.js 26 or newer (Vitest 5.1.2 does not support Node 25), npm, Bun 1.5.0, Go 1.25, and a platform supported by Next.js 15.5.9 and Playwright's Chromium. The Tinfra packages in this checkout are version `0.0.0`; build and pack them using the distribution smoke tooling. From the repository root, choose new, empty absolute paths for the artifacts and isolated consumer:

```sh
export PACK_DIR=/absolute/path/to/packed-tinfra-artifacts
export EXAMPLE_DIR=/absolute/path/to/a/new/next-ssr-consumer
mkdir -p "$PACK_DIR" "$EXAMPLE_DIR"
bun install --frozen-lockfile
bun run build:clean
bun tooling/distribution/src/consumer/smoke.ts "$PACK_DIR"
PLATFORM="$(node -p "process.platform + '-' + process.arch")"
tar -C examples/next-ssr --exclude=node_modules --exclude=.next --exclude=.tinfra -cf - . | tar -C "$EXAMPLE_DIR" -xf -
cd "$EXAMPLE_DIR"
npm install --no-audit --no-fund "$PACK_DIR"/tinfra-*.tgz "$PACK_DIR/discovery-go-$PLATFORM-0.0.0.tgz"
npx playwright-core install chromium
npx tinfra generate site
npx tinfra generate site --check
npx tinfra test home.test.ts
node -e "const fs = require('node:fs'); const p = 'tsconfig.json'; const c = JSON.parse(fs.readFileSync(p, 'utf8')); c.compilerOptions.moduleResolution = 'bundler'; c.include.push('.tinfra/*/registry.d.ts'); fs.writeFileSync(p, JSON.stringify(c, null, 2) + '\n')"
npx tsc --noEmit
```

The smoke command also runs the distribution consumer checks and packs both supported Go analyzer platforms; the install selects only the current platform's analyzer. The analyzer artifacts are currently available for `linux-x64` and `darwin-arm64`; other platforms cannot use these instructions unchanged. Install all non-platform Tinfra tarballs together, not just `tinfra` and `tinfra`: the CLI and their transitive workspace packages must resolve to those local artifacts rather than registry copies. Check `package-lock.json` for local `file:` resolutions for the Tinfra packages and `npm ls` for the installed dependency tree. `@tinfra/kit` is a transitive CLI dependency, not an application or configuration dependency. The Playwright peer and Chromium are explicit prerequisites; the driver does not download the browser. Playwright may require additional operating-system libraries.

`tinfra generate` writes `.tinfra/site/web.ts`, the model registration and its ownership manifest; do not edit them. Generation and `--check` do not start Next.js. The test must run through `tinfra test`, not directly through Vitest, so Tinfra can acquire and release the service and test-scoped client. On its first start Next creates `.next/`, `next-env.d.ts` and a local `tsconfig.json` in the isolated consumer. The command above adds the generated registry for type checking and selects `bundler` module resolution: Next's generated `node` setting resolves to the deprecated `node10` mode, which TypeScript 6 rejects. Regenerate the model before type checking whenever the contract changes.

In the repository, `bun run lint`, `bun run typecheck`, and `bun run verify:fast` build the packages as needed and generate this example's model before the type-aware checks. The root TypeScript configuration includes the generated registry explicitly. Generation preserves unowned files and rejects ownership conflicts; it never starts Next. The standalone example declares TypeScript and the Node, React, and React DOM type packages explicitly.

The `dev` script fixes the server to `127.0.0.1:3100`, and the Tinfra service declares that same port. If it is already occupied, startup fails instead of intentionally reusing that server. The default CLI error is generic (`Resource site failed during acquire`); run `npx tinfra --verbose test home.test.ts` to see the underlying `EADDRINUSE` conflict. Free the port before running the test. The pre-start check cannot reserve the port: another process could bind it between the check and startup. Tinfra stops the process it started when the session ends.

## Evidence and limits

The JSON contract is reviewed input, not a crawl. The tests inspect two raw SSR responses for fresh IDs and initial content, then exercise the hydrated greeting, blank names and page isolation through the injected client. `npx tinfra discover-web` can report static route evidence without starting the app; it does not update the contract or establish that a route is reachable. Live observation requires explicit consent, runs normal page JavaScript and network requests, and may have incomplete coverage; its observed facts are not authoritative declarations. The browser request log cannot observe requests made by the server while rendering SSR. This example does not verify server-side network traffic or other browsers, framework versions, or platforms.
