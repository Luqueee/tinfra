---
title: 'Test a Go backend with TypeScript'
description: 'Start a Go HTTP server from a TypeScript test on a free port and assert on its response.'
group: Recipes
order: 220
seoTitle: 'How to test a Go backend with TypeScript | Tinfra'
---

The TypeScript test calls a Go pricing service over HTTP. Tinfra runs the service with `command: ['go', 'run', '.']` and waits for its health endpoint before the test requests a price. The Go application doesn't need a Tinfra dependency.

## Requirements

Use Node.js 24 and Go 1.25 or newer. The Go process runs on the host, so Docker isn't required. Initialize the test project in an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5
```

## The server

Save the Go module in `api/`. The `/health` endpoint indicates when the server can accept requests. The test uses a separate endpoint, `/price`, to check the value returned to a caller.

```go title="api/main.go"
package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
)

func main() {
	http.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {})
	http.HandleFunc("GET /price", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"cents":2500}`)
	})
	log.Fatal(http.ListenAndServe("127.0.0.1:"+os.Getenv("PORT"), nil))
}
```

```text title="api/go.mod"
module example.com/api

go 1.25
```

## The project and test

Place the configuration and test in the parent directory of `api/`. The `service` binding runs Go from the module directory and supplies a free port through `PORT`. The first `go run` may need to compile the application, so the readiness check allows 120 seconds.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    cwd: fileURLToPath(new URL('./api/', import.meta.url)),
    command: ['go', 'run', '.'],
    listen: { env: 'PORT' },
    ready: { type: 'http', path: '/health', timeoutMs: 120_000 },
  }),
);
```

```ts title="price.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('returns the price', async ({ api }) => {
  const response = await fetch(`${api.url}/price`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ cents: 2500 });
});
```

```sh title="Terminal"
npx tinfra test
```

A passing test confirms that `/price` returned a `200` response with the expected amount in cents. The readiness check alone only establishes that `/health` responded successfully.

## Break it

Change `2500` in `main.go` and rerun the test. The status still matches, but the `toEqual` assertion fails. Restore the original price after checking the failure.

If `api` never becomes ready, the test hasn't reached the price assertion. Run `go run .` in `api/` with `PORT=3000` to check for compilation or startup errors.

## Next

For supported Gin and Fiber routes, you can [generate a typed contract](/guides/generation) from source. If you already have Go tests, `go-test.test.ts` in the [Go checkout example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/go-checkout) shows how to run `go test` against databases managed by Tinfra.

The [polyglot services recipe](/recipes/polyglot-services) uses this pricing service as a dependency of a Node.js application.
