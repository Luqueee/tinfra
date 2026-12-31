---
'tinfra': minor
---

Attach additional client factories with `clients: { admin: makeAdmin }` and use `api.clients.admin` next to `api.client`. You can also declare named clients without a primary client. The names `client` and `clients` are reserved for these objects, not resource outputs.

Declare the protocols a client can use with `endpoints` on a service, container or borrowed resource. For example, `external({ url }, { endpoints: { url: { protocol: 'http' } } })` gives a client an explicit HTTP endpoint without transferring ownership. Replacements made with `with` must preserve the capabilities the project uses. Invalid lifetime combinations now fail during type checking where possible and always before startup.
