#!/usr/bin/env bash
# Usage: verify-analyzer.sh <tinfra.tgz> | --sources
# Rejects a tinfra tarball whose packaged Go analyzer is missing, damaged, built from other sources
# than this checkout's, or unlicensed. `--sources` prints the digest the build must have recorded.
set -euo pipefail

analyzer=$(cd "$(dirname "$0")/../../../../packages/tinfra/analyzer" && pwd)

# The listing `build/go/wasm.ts` digests.
sources() {
  (cd "$analyzer" &&
    find . \( -path ./build -o -path ./test -o -name testdata \) -prune -o -type f \
      \( \( -name '*.go' ! -name '*_test.go' \) -o -name go.mod -o -name go.sum -o -path ./wasm/worker.js \) -print |
    sed 's|^\./||' | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -d' ' -f1)
}

if [[ $1 == --sources ]]; then
  sources
  exit
fi

fail() {
  echo "$1" >&2
  exit 1
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xzf "$1" -C "$work"
root=$work/package
record=$root/analyzer/build/analyzer.json
manifest=$root/dist/embedded/manifest.json
[[ -f $record && -f $manifest ]] || fail "$1 does not contain the Go analyzer"

[[ $(jq -r .sources "$record") == "$(sources)" ]] || fail 'stale Go analyzer: built from other sources'
for pair in go-discovery-wasm:analyzer.wasm go-discovery-runtime:wasm_exec.js go-discovery-worker:worker.js; do
  id=${pair%:*} file=${pair#*:}
  asset=$root/dist/embedded/assets/$id
  [[ -f $asset ]] || fail "missing analyzer asset $id"
  sum=$(sha256sum "$asset" | cut -d' ' -f1)
  jq -e --arg id "$id" --arg sum "$sum" --argjson size "$(wc -c < "$asset")" \
    'any(.assets[]; .id == $id and .sha256 == $sum and .size == $size)' "$manifest" > /dev/null ||
    fail "analyzer asset $id does not match the manifest"
  [[ $(jq -r --arg file "$file" '.files[$file]' "$record") == "$sum" ]] || fail "stale analyzer asset $id"
done
[[ $(head -c4 "$root/dist/embedded/assets/go-discovery-wasm" | od -An -tx1 | tr -d ' \n') == 0061736d ]] ||
  fail 'the Go analyzer is not WebAssembly'

jq -e '.modules | length > 0' "$record" > /dev/null || fail 'the Go analyzer records no modules'
for module in go $(jq -r '.modules[]' "$record"); do
  [[ -s $root/analyzer/build/licenses/$module/LICENSE ]] || fail "missing licence of $module"
done
