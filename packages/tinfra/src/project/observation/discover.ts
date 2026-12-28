import { realpath } from 'node:fs/promises';
import { decodeWebContract } from '../../protocols/contracts/web';
import type { WebContract } from '../../protocols/contracts/web';
import { resolveWebDiscovery } from '../../sources/core';
import type {
  WebDiscoveryAdapter,
  WebDiscoveryDiagnostic,
  WebDiscoveryLevel,
  WebDiscoveryResult,
} from '../../sources/core';
import type { Bindings, Tinfra, WebBindingMetadata } from '../../runtime/environment';
import { nextAppRouter, reactRouterFramework } from '../../sources';
import { observedPages, routeCandidate, sortWebDiagnostics } from './observed-model';
import { protectAdapter } from './privacy';
import { staticCoverage, trackStaticCoverage } from './saved-artifacts';

export interface ResolvedWebModel {
  readonly result: WebDiscoveryResult;
  readonly contract: WebContract;
  readonly candidates: readonly string[];
  readonly staticCoverage?: 'complete' | 'incomplete' | 'unknown' | undefined;
}
export interface AutomaticWebRequest {
  readonly cwd: string;
  readonly outputRoot?: string;
  readonly signal: AbortSignal;
  readonly type: string | undefined;
  readonly project: string | undefined;
  readonly hasConfiguredWeb: boolean;
  readonly tinfra: Tinfra<Bindings>;
  readonly bindingName?: string;
  readonly observe?: (name: string, metadata: WebBindingMetadata) => Promise<ResolvedWebModel>;
  readonly check?: boolean;
}

export function isPathlessWeb(binding: {
  readonly source: { readonly kind: string; readonly path?: string };
}): boolean {
  return binding.source.kind === 'web' && binding.source.path === undefined;
}

export async function assertDistinctAutomaticWeb(
  tinfra: Tinfra<Bindings>,
  selected: readonly (readonly [
    string,
    { readonly source: { readonly kind: string; readonly path?: string } },
  ])[],
): Promise<void> {
  const directories = new Map<string, string>();
  for (const [name, binding] of selected) {
    if (!isPathlessWeb(binding)) continue;
    const metadata = tinfra.webBinding(name);
    if (!metadata) continue;
    const directory = await realpath(metadata.cwd);
    const previous = directories.get(directory);
    if (previous !== undefined)
      throw new Error(
        `Ambiguous automatic web bindings: ${previous}, ${name} share ${directory}. Select one with tinfra generate <name>.`,
      );
    directories.set(directory, name);
  }
}

export function shouldSkipWeb(options: AutomaticWebRequest): boolean {
  return (
    options.bindingName === undefined &&
    (options.project !== undefined ||
      (options.type !== undefined && options.type !== 'web') ||
      options.hasConfiguredWeb)
  );
}

export async function resolveWebModelForRequest(
  options: AutomaticWebRequest,
): Promise<ResolvedWebModel> {
  const name = options.bindingName;
  if (name === undefined) return resolveWebModel(options.cwd, options.signal);
  const metadata = options.tinfra.webBinding(name);
  if (!metadata)
    throw new Error(
      `Web binding "${name}" needs a direct HTTP process service with a fixed port, literal inputs, and an explicit Playwright or Puppeteer driver; Tinfra does not execute binding factories or resolve references to infer them.`,
    );
  const observe = options.observe;
  return resolveConfiguredWebModel(
    metadata,
    options.signal,
    observe ? () => observe(name, metadata) : undefined,
  );
}

function unknownLiveCheck(options: AutomaticWebRequest) {
  return options.check === true && options.bindingName !== undefined;
}

function observedOnlyBinding(options: AutomaticWebRequest, level: WebDiscoveryLevel | undefined) {
  return options.bindingName !== undefined && level === 'N0';
}

function missingWebTarget(candidates: readonly string[], observedOnly: boolean, unknown: boolean) {
  return candidates.length === 0 && !observedOnly && !unknown;
}

export function validateWebModel(options: AutomaticWebRequest, model: ResolvedWebModel) {
  const { result, candidates } = model;
  const unknown = unknownLiveCheck(options);
  const observedOnly = observedOnlyBinding(options, result.level);
  if (missingWebTarget(candidates, observedOnly, unknown)) {
    failWithoutWebTarget(
      result.diagnostics,
      options.type === 'web' || options.bindingName !== undefined,
    );
    return undefined;
  }
  const unresolved = result.diagnostics.filter(({ code }) => code === 'UNVERIFIED_VERSION');
  if (candidates.length > 0 && unresolved.length > 0)
    throw new Error(
      `Cannot select a web target while another declared framework has an unverified installed version: ${unresolved.map(({ message }) => message).join('; ')}. Install or remove the declared dependency and retry.`,
    );
  if (candidates.length > 0 || observedOnly)
    assertOneWebTarget(candidates, result.level, options.bindingName !== undefined);
  return unknown;
}

export function failWithoutWebTarget(
  diagnostics: readonly WebDiscoveryDiagnostic[],
  requested: boolean,
): void {
  if (!requested) return;
  const details = diagnostics.map(({ code, message }) => `${code}: ${message}`).join('; ');
  throw new Error(
    details
      ? `Web discovery found no supported target: ${details}`
      : 'No supported web target found. Supported static targets are Next.js App Router and React Router v7 Framework.',
  );
}

export function assertOneWebTarget(
  candidates: readonly string[],
  level: WebDiscoveryLevel | undefined,
  selectedBinding: boolean,
): void {
  if (candidates.length > 1)
    throw new Error(
      `Ambiguous web targets: ${candidates.join(', ')}. --type web selects the source type, not a target; configure one web contract explicitly.`,
    );
  if (level !== 'N1' && !(selectedBinding && level === 'N0'))
    throw new Error('Web route evidence was detected without a supported discovery capability.');
}

/** Resolve registered local route conventions and consented browser facts into a portable model. */
export async function resolveWebModel(
  cwd: string,
  signal: AbortSignal,
  observation?: WebDiscoveryAdapter,
  containsProtected?: (text: string) => boolean,
): Promise<ResolvedWebModel> {
  const staticDiagnostics: WebDiscoveryDiagnostic[] = [];
  const adapters: WebDiscoveryAdapter[] = [nextAppRouter(), reactRouterFramework()].map((adapter) =>
    trackStaticCoverage(
      containsProtected ? protectAdapter(adapter, containsProtected) : adapter,
      staticDiagnostics,
    ),
  );
  if (observation !== undefined)
    adapters.push(containsProtected ? protectAdapter(observation, containsProtected) : observation);
  const resolved = await resolveWebDiscovery(adapters, { cwd, signal, levelCap: 'N1' });
  const { pages, diagnostics: identityDiagnostics } = observedPages(
    resolved.evidence,
    containsProtected,
  );
  const stateBoundDiagnostics: WebDiscoveryDiagnostic[] = pages.some(
    ({ elements }) => elements.length > 0,
  )
    ? [
        {
          code: 'WEB-LOCATOR-STATE-BOUND',
          message:
            'Observed role-and-name locators are unique only in the captured page state; uniqueness and element identity are not guaranteed in other states or later.',
        },
      ]
    : [];
  const diagnostics = sortWebDiagnostics([
    ...resolved.diagnostics,
    ...identityDiagnostics,
    ...stateBoundDiagnostics,
  ]);
  const result: WebDiscoveryResult = { ...resolved, diagnostics };
  const routeEvidence = result.evidence.filter(({ kind }) => kind === 'route').map(routeCandidate);
  const contract = decodeWebContract({ version: 1, protocol: 'web', pages, routeEvidence });
  return {
    result,
    contract,
    candidates: result.fingerprints.map(({ adapter }) => adapter),
    staticCoverage: staticCoverage(staticDiagnostics, result.fingerprints.length),
  };
}

/** Produce reviewable evidence without changing the project's contract or generated files. */
export async function discoverWeb(cwd: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const { result, contract } = await resolveWebModel(cwd, signal);
  return {
    level: result.level,
    routeEvidence: contract.routeEvidence ?? [],
    diagnostics: result.diagnostics,
    conflicts: result.conflicts,
  };
}
export async function resolveConfiguredWebModel(
  metadata: WebBindingMetadata,
  signal: AbortSignal,
  observe?: () => Promise<ResolvedWebModel>,
): Promise<ResolvedWebModel> {
  const staticModel = await resolveWebModel(
    metadata.cwd,
    signal,
    undefined,
    metadata.containsProtected,
  );
  if (staticModel.candidates.length > 1)
    throw new Error(
      `Ambiguous web targets: ${staticModel.candidates.join(', ')}. Select one supported target before observation.`,
    );
  if (!observe) return staticModel;
  const observed = await observe();
  return {
    ...observed,
    candidates: staticModel.candidates,
    staticCoverage: staticModel.staticCoverage,
  };
}
