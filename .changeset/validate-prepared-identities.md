---
'tinfra': patch
---

Schema-checked MongoDB inserts now reject a changed `_id` or an unstable transformation before writing. Keep the same identity and use schemas that accept their own output. The check accounts for MongoDB returning `_id` first. The document driver conformance suite also checks that preparation assigns an identity and keeps the read view independent of the write.
