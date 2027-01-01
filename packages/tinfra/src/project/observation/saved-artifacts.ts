import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { decodeWebContract } from '../../protocols/contracts/web';
import type { WebContract } from '../../protocols/contracts/web';
import type { WebDiscoveryAdapter, WebDiscoveryDiagnostic } from '../../sources/core';
import { Schema } from 'effect';

interface LocalWebEvidence {
  readonly contract: WebContract;
  readonly candidates: readonly string[];
  readonly staticCoverage?: 'complete' | 'incomplete' | 'unknown' | undefined;
}

const manifestSchema = Schema.Struct({
  version: Schema.Literal(1),
  generator: Schema.Literal('tinfra-web-model-3'),
  dependencies: Schema.Record(Schema.String, Schema.String),
  sources: Schema.Array(Schema.Struct({ id: Schema.String, sha256: Schema.String })),
  files: Schema.Record(Schema.String, Schema.String),
});
const decodeManifest = Schema.decodeUnknownSync(manifestSchema, { onExcessProperty: 'error' });
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const expected = ['discovery.json', 'web.json', 'web.ts'];
const incompleteStaticDiagnostics: Readonly<Record<string, true>> = {
  INCOMPLETE_COVERAGE: true,
  PROJECT_FILE_SKIPPED: true,
  SYMLINK: true,
  UNSUPPORTED_DIRECTORY: true,
  UNSUPPORTED_SEGMENT: true,
  UNSUPPORTED_PAGE: true,
  UNSUPPORTED_ROUTE: true,
  INVALID_ROUTES: true,
  AMBIGUOUS_ROUTES: true,
  MISSING_ROUTES: true,
  AMBIGUOUS_ROOT: true,
  MISSING_ROOT: true,
};

export function trackStaticCoverage(
  adapter: WebDiscoveryAdapter,
  diagnostics: WebDiscoveryDiagnostic[],
): WebDiscoveryAdapter {
  return {
    ...adapter,
    detect: async (context) => {
      const result = await adapter.detect(context);
      diagnostics.push(...result.diagnostics);
      return result;
    },
    discover: async (context) => {
      const result = await adapter.discover(context);
      diagnostics.push(...result.diagnostics);
      return result;
    },
  };
}

export function staticCoverage(diagnostics: readonly WebDiscoveryDiagnostic[], candidates: number) {
  if (diagnostics.some(({ code }) => incompleteStaticDiagnostics[code])) return 'incomplete';
  if (candidates !== 1 || diagnostics.some(({ code }) => code !== 'UNANALYZED_CONFIGURATION'))
    return 'unknown';
  return 'complete';
}

function localEvidenceMatches(
  previous: { readonly candidates: unknown },
  contract: WebContract,
  model: LocalWebEvidence,
) {
  return (
    JSON.stringify(previous.candidates) === JSON.stringify(model.candidates) &&
    JSON.stringify(contract.routeEvidence ?? []) ===
      JSON.stringify(model.contract.routeEvidence ?? [])
  );
}

function isEvidence(value: unknown): value is { readonly observed: boolean } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'observed' in value &&
    typeof value.observed === 'boolean'
  );
}

function parseEvidence(recorded: string): { readonly observed: boolean } | undefined {
  try {
    const previous: unknown = JSON.parse(recorded);
    return isEvidence(previous) ? previous : undefined;
  } catch {
    return undefined;
  }
}

async function checkSavedFiles(
  cwd: string,
  directory: string,
  files: Readonly<Record<string, string>>,
  readOwned: (path: string) => Promise<string | undefined>,
) {
  const missing: string[] = [];
  const stale: string[] = [];
  for (const name of expected) {
    const path = `${directory}${name}`;
    const content = await readOwned(resolve(cwd, path));
    if (content === undefined) missing.push(path);
    else if (digest(content) !== files[name]) stale.push(path);
  }
  return { missing, stale: [...missing, ...stale] };
}

function savedManifest(previous: object, text: string, model: LocalWebEvidence) {
  try {
    if (!('contract' in previous) || !('candidates' in previous)) return undefined;
    const contract = decodeWebContract(previous.contract);
    const manifest = decodeManifest(JSON.parse(text));
    if (
      text !== `${JSON.stringify(manifest, null, 2)}\n` ||
      JSON.stringify(Object.keys(manifest.files).toSorted()) !== JSON.stringify(expected) ||
      Object.keys(manifest.dependencies).length !== 0 ||
      JSON.stringify(manifest.sources) !==
        JSON.stringify([
          { id: 'tinfra:automatic-web-discovery', sha256: digest(JSON.stringify(contract)) },
        ]) ||
      !localEvidenceMatches(previous, contract, model)
    )
      return undefined;
    return manifest;
  } catch {
    return undefined;
  }
}

/** Validate saved evidence, not the current state of the running application. */
export async function checkObservedArtifacts(
  cwd: string,
  paths: readonly string[],
  model: LocalWebEvidence,
  readOwned: (path: string) => Promise<string | undefined>,
) {
  const discoveryPath = paths.find((path) => path.endsWith('/discovery.json'));
  if (!discoveryPath) return { unknown: true, missing: paths, stale: paths };
  const recorded = await readOwned(resolve(cwd, discoveryPath));
  if (!recorded) return { unknown: true, missing: paths, stale: paths };
  const previous = parseEvidence(recorded);
  if (!previous) return { unknown: true, missing: [], stale: paths };
  if (!previous.observed) return { unknown: false, missing: [], stale: [] };
  if (model.staticCoverage !== 'complete') return { unknown: true, missing: [], stale: paths };
  const directory = discoveryPath.slice(0, -'discovery.json'.length);
  const text = await readOwned(resolve(cwd, directory, 'tinfra-manifest.json'));
  const manifest = text && savedManifest(previous, text, model);
  if (!manifest) return { unknown: true, missing: [], stale: paths };
  return { unknown: true, ...(await checkSavedFiles(cwd, directory, manifest.files, readOwned)) };
}
