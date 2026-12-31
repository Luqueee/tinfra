---
'tinfra': minor
---

MongoDB now rejects a schema-checked insert before writing if the BSON representation would fail validation on read. For example, a schema that only accepts `Buffer` rejects bytes that would come back as `Binary`. Accept both forms or use `Binary`. UUIDs and binary subtypes keep their meaning. Omit optional fields if you do not want explicit `undefined` values to come back as `null`.

For a collection with a schema, MongoDB's `insert` now returns the validated read representation once the write succeeds. If the schema accepts both `Buffer` and `Binary` unchanged, the result is `Binary`.

Document drivers can supply `prepare(document)` to return the document to write and an independent `stored` view of what a read would return, with the same identity. This check is optional for other drivers and does not run for collections without a schema.
