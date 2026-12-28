#!/bin/sh
set -eu

probe='wget -q -T 10 -O /dev/null https://github.com && echo "reached https://github.com" || echo "no network"'

# A machine has no network unless you ask for one. --rm removes it when the command ends.
nestlet run --rm alpine sh -c "$probe"
nestlet run --rm --network alpine sh -c "$probe"
