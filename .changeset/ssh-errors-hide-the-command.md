---
'@tinfra/workspaces': patch
---

Errors of `sshDocker` no longer contain the command that ran on the host, which includes the values of `env`. This happened when `ssh` failed without a message of its own and when a start was cancelled.
