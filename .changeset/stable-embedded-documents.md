---
'tinfra': patch
---

Schema-checked MongoDB inserts now verify stability after BSON decoding, including field order in embedded documents, and reject unstable results before writing.
