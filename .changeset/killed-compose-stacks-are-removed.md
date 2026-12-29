---
'tinfra': patch
---

If a run that uses a Compose file is killed, its containers and network are now removed within seconds. Before, they stayed running and `tinfra clean` did not find them. Tinfra starts a small container (`testcontainers/ryuk`) for this, as `docker()` already does; if it cannot start, you get a warning and your stack starts anyway.
