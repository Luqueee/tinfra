---
'tinfra': minor
---

`http.faults(net)` breaks the calls you choose while your code runs: a lost reply, an unreachable
service, an error status or a delay. `when` picks calls by headers or body. The run rejects when no
call could be broken as declared, and calls that no fault selects keep streaming.
