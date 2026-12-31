---
'tinfra': patch
'@tinfra/kit': patch
---

Closing a key-value client cancels pending `database(n)` requests instead of handing out a closed client. If selecting the database and closing its connection both fail, the selection error comes first.

The Redis driver now closes the connection without queuing `QUIT` behind a command that the server might never answer.

For a collection with a schema, Tinfra now rejects an insert before writing if the schema changes its own output in place on the second validation or if `structuredClone` cannot copy the document. Keep functions out of the stored data. The check compares observable data, not private class state. The original values, including dates and database identities, still go to the driver.

Kit rejects backslashes anywhere in HTTP readiness paths, just as the runtime does.
