---
'tinfra': minor
---

The PostgreSQL and MySQL drivers bind every value with the database's own parameters, and each call runs one statement.

- **MySQL** uses server-side prepared statements: values are no longer written into the statement text, whatever `sql_mode` says about quotes. A `FLOAT` column reads back as its stored binary value, for example `1.100000023841858` for `1.1`.
- **MySQL** `insert` now refuses before it writes anything when it could not give the stored row back: a table without a primary key, or a key column that is neither given nor `AUTO_INCREMENT`. Before, the row was written and the call then failed or returned nothing. An `AUTO_INCREMENT` key given as `0` now returns the row that was stored.
- **MySQL** closing a connection while a statement is running drops the connection instead of waiting for the statement.
- **PostgreSQL** uses the extended query protocol, so a statement text with several statements is refused.
- Closing a relational connection twice at once now waits for the same close both times, and only the first call reports its failure.
- `conformance.relational` also checks parameter binding, returned rows and the refusal of a second statement for `drivers.postgres` and `drivers.mysql`. Drivers you define with `defineRelationalDriver` are checked as before.
