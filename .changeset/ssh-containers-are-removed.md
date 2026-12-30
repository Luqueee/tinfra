---
'@tinfra/workspaces': patch
---

`sshDocker` no longer leaves a service running on your server when `ssh` is cut or the start is cancelled while the container is being created or started. Tinfra now removes that container. If you cancel while the image is still downloading, a stopped container may be left; it has the label `tinfra.workspace=ssh-docker`.
