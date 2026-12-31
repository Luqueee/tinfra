---
'tinfra': minor
---

The next HTTP client, which is not exported yet, tells a request that got no response from a broken
response. A refused or lost connection, a DNS failure and the call's own deadline reject with a
`TransportError` that has a `code`; an abort by the caller or owner keeps its reason, also when a
custom `fetch` ignores the signal; a deadline that runs out before anything was sent rejects with
the `TimeoutError` itself. A response that breaks its contract is never read as a success or a
refusal; a body that fails after its status rejects with a `ResponseError` that keeps that status
and the original cause. Both are `TinfraError`s; the code of a `ResponseError` is `http_response`.
