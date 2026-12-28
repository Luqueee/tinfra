#!/bin/sh
set -eu

# The CLI runs the image's ENTRYPOINT and CMD when you give no command. The SDKs do not.
nestlet run --rm hello-world | grep '^Hello'
