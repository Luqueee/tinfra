#!/usr/bin/env bash
set -euo pipefail

verify=tooling/distribution/src/consumer/verify-release.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
out=$tmp/artifacts
mkdir -p "$out" "$tmp/package"
version=0.1.0-alpha.0
source=0123456789abcdef0123456789abcdef01234567
printf '%s\n' "$version" > "$out/VERSION"
printf '%s\n' "$source" > "$out/SOURCE_COMMIT"
touch "$out/CHANGELOG.md" "$tmp/package/LICENSE"

# A minimal tinfra payload that `verify-analyzer.sh` accepts.
analyzer() {
  local files=$tmp/package/dist/embedded assets='[]' recorded='{}' pair id file sum
  rm -rf "$tmp/package/dist" "$tmp/package/analyzer"
  mkdir -p "$files/assets" "$tmp/package/analyzer/build/licenses/"{go,golang.org/x/tools@v1}
  for pair in go-discovery-wasm:analyzer.wasm go-discovery-runtime:wasm_exec.js go-discovery-worker:worker.js; do
    id=${pair%:*} file=${pair#*:}
    printf '\0asm%s' "$id" > "$files/assets/$id"
    sum=$(sha256sum "$files/assets/$id" | cut -d' ' -f1)
    assets=$(jq --arg id "$id" --arg sum "$sum" --argjson size "$(wc -c < "$files/assets/$id")" \
      '. + [{id:$id, sha256:$sum, size:$size}]' <<< "$assets")
    recorded=$(jq --arg file "$file" --arg sum "$sum" '.[$file] = $sum' <<< "$recorded")
  done
  jq -n --argjson assets "$assets" '{assets:$assets}' > "$files/manifest.json"
  jq -n --arg sources "$(bash "$(dirname "$verify")/verify-analyzer.sh" --sources)" --argjson files "$recorded" \
    '{sources:$sources, modules:["golang.org/x/tools@v1"], files:$files}' > "$tmp/package/analyzer/build/analyzer.json"
  echo licence | tee "$tmp/package/analyzer/build/licenses/go/LICENSE" \
    > "$tmp/package/analyzer/build/licenses/golang.org/x/tools@v1/LICENSE"
}
pack() {
  local index=$1 name=$2 dependency=$3
  jq -n --arg name "$name" --arg version "$version" --arg dependency "$dependency" \
    '{name:$name, version:$version, license:"MIT", dependencies:{tinfra:$dependency}}' > "$tmp/package/package.json"
  tar -czf "$out/$index.tgz" -C "$tmp" package
}
checksums() { (cd "$out" && sha256sum -- *.tgz > SHA256SUMS); }
run_verify() { bash "$verify" "$out" "$version" "$source" "$1" "$tmp/order"; }
analyzer
pack 1 tinfra "$version"
rm -rf "$tmp/package/dist" "$tmp/package/analyzer"
pack 2 @tinfra/kit "$version"
pack 3 @tinfra/workspaces "$version"
pack 4 @tinfra/cli "$version"
checksums
run_verify alpha
diff -u <(printf '%s\n' "$out"/{1,2,3,4}.tgz) "$tmp/order"
if run_verify latest; then echo 'prerelease latest accepted' >&2; exit 1; fi
printf '%s\n' 1111111111111111111111111111111111111111 > "$out/SOURCE_COMMIT"
if run_verify alpha; then echo 'wrong source accepted' >&2; exit 1; fi
printf '%s\n' "$source" > "$out/SOURCE_COMMIT"
sed -i '$d' "$out/SHA256SUMS"
if run_verify alpha; then echo 'incomplete checksums accepted' >&2; exit 1; fi
checksums
printf 'tampered' >> "$out/1.tgz"
if run_verify alpha; then echo 'tampered archive accepted' >&2; exit 1; fi

# Each damage to the Go analyzer must be rejected for its own reason.
rejects() {
  local reason=$1
  shift
  analyzer
  (cd "$tmp/package" && "$@")
  pack 1 tinfra "$version"
  checksums
  if run_verify alpha 2> "$tmp/error"; then echo "accepted: $reason" >&2; exit 1; fi
  grep -Fq "$reason" "$tmp/error" || { cat "$tmp/error" >&2; exit 1; }
}
rejects 'does not contain the Go analyzer' rm -rf analyzer dist
rejects 'missing analyzer asset' rm dist/embedded/assets/go-discovery-worker
rejects 'does not match the manifest' truncate -s 5 dist/embedded/assets/go-discovery-runtime
rejects 'stale Go analyzer: built from other sources' sed -i 's/"sources": "/"sources": "0/' analyzer/build/analyzer.json
rejects 'stale analyzer asset' sed -i 's/"analyzer.wasm": "/"analyzer.wasm": "0/' analyzer/build/analyzer.json
rejects 'missing licence of golang.org/x/tools' rm 'analyzer/build/licenses/golang.org/x/tools@v1/LICENSE'
rejects 'missing licence of go' rm analyzer/build/licenses/go/LICENSE

analyzer
pack 1 tinfra "$version"
rm -rf "$tmp/package/dist" "$tmp/package/analyzer"
pack 2 @tinfra/kit 'workspace:*'
checksums
if run_verify alpha; then echo 'workspace dependency accepted' >&2; exit 1; fi
pack 2 @tinfra/kit "$version"
pack 4 @tinfra/kit "$version"
checksums
if run_verify alpha; then echo 'duplicate package accepted' >&2; exit 1; fi
printf 'Artifact verification tests passed\n'
