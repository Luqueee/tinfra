---
'tinfra': patch
---

Each session now removes its `tinfra-<session>` directory of logs from the temporary folder. It used to stay there, empty.
