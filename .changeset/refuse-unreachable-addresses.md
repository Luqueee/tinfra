---
'tinfra': minor
---

A container on a bridged network that would receive a loopback address of another resource, with
`ref` or `template`, now fails before it starts with the error `unreachable_address`. It used to fail
later, as a readiness timeout or a refused connection. Set `network: 'host'` on that container. If the
address is only for a browser, write the host yourself and reference the port.
