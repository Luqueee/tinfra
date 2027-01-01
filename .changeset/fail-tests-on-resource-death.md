---
'tinfra': patch
---

A test now fails at once when a resource created for it (`fresh: 'test'`) dies, instead of waiting
for the test body to return. `get` of a `clientScope: 'test'` dependency now returns its client also
when another `get` started the resource first.
