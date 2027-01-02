---
'tinfra': minor
---

`page.observe(operation, action)` reads the exchange your action makes the page perform, without sending it again, and validates it against the operation's schemas. Pass a map of operations to await several exchanges of one action. Request and response bodies are available in Chromium; Firefox and WebKit give status and source with `{ capture: 'metadata' }`.

Requests are expected on the origin the page is on; `match: { origin: 'http://localhost:8000' }` observes an API on another one. A map of operations takes no `match`: nest two calls to observe two origins in one action.

With a `fixture`, `runWebDriverConformance` also checks the exchange capture of a driver that declares one. Such a fixture answers its GET with the body `tinfra response`, holds those replies while the function that its `hold()` returns is not called and, for request bodies, has a "Send body" button that POSTs `tinfra request` to `/api/conformance`.
