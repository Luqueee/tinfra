---
'tinfra': minor
---

Remove `migrateOn: 'start'` from PostgreSQL and MySQL declarations. `migrate` now runs once on a new shared database before dependents start, or once on the private template when using isolation. Don't also schedule that command as a job. A fresh database gets its own migration, not a replay on every connection or copy.

For data that may survive a session, use `migrate: { command: ['./migrate'], history: 'migrator' }` only on an owned database and only if your migrator handles locking and history. Introspection, including `--check`, refuses a migration on retained, uncertain or borrowed data. Tinfra never migrates borrowed databases. Component and adapter authors can declare `data: 'new'` only when every acquisition guarantees a fresh disposable database.
