export { defineSourceAdapter } from './adapter';
export { SourceError } from './error';
export type { SourceAdapter, SourceAdapterDefinition, SourceContext } from './adapter';
export type { ContractImporter, ImportDiagnostic, ImportResult } from './importer';
export { parseRoutePattern } from './route';
export type { RoutePattern } from './route';
export { httpMethods, validateSelections } from './selection';
export type { DiscoveryMethod, OperationSelection } from './selection';
export { inspectScriptSource, sha256 } from './fingerprint';
export { sourcePackageIdentity, treeDigest } from './fingerprint';
export type {
  ExpressSourceOptions,
  FastifySourceOptions,
  FiberSourceOptions,
  GinSourceOptions,
  GoSourceOptions,
  OpenApiSourceOptions,
  TypeSpecSourceOptions,
} from './sources';
export { resolveWebDiscovery } from './adapter';
export type {
  FrontendAdapter,
  FrontendDiagnostic,
  FrontendEvidence,
  FrontendManager,
  StartPlan,
  StartPlanResult,
} from './adapter';
export type {
  WebDiscoveryAdapter,
  WebDiscoveryContext,
  WebDiscoveryDiagnostic,
  WebDiscoveryLevel,
  WebDiscoveryResult,
  WebEvidence,
  WebEvidenceConflict,
  WebEvidenceValue,
  ProjectFilesPort,
} from './adapter';
