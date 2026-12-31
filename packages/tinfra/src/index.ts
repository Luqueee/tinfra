export { tinfra } from './runtime/environment';
export type { TinfraTest, TinfraTestOptions, Tinfra } from './runtime/environment';
export type { StartOptions, TestContext, ScopeKind, ValueOptions } from './runtime/environment';
// Not for annotating by hand: a `declaration: true` project must name them to export its config.
export type { NoBindings, ResourceBinding } from './runtime/environment';
export { TinfraError } from './runtime/errors';
export { ref, template } from './runtime/resources';
export type { IsolationScope, Ref, Resource, Template } from './runtime/resources';
export { ResourceError } from './runtime/execution';
export { CycleError } from './runtime/execution/graph';

// Pending: each of these keeps its place here until a later phase brings its replacement.
export { atOnce } from './protocols/at-once';
export type { AtOnceScenario } from './protocols/at-once';
export { Fragile } from './protocols/network';
export type { SurvivalReport, SurvivalScenario, SurvivalTry } from './protocols/network';
export type { StackHandle, StackOptions, StackUse, UseBindings } from './runtime/environment';
export { withSession } from './runtime/execution';
export type { SessionOutputs } from './runtime/environment';
export { webClient } from './protocols/clients/web';
export type { WebModels } from './protocols/clients/web';
export { generated } from './runtime/environment/clients/manifest';
export type { Generated } from './runtime/environment/clients/manifest';
export { createHttpClient } from './protocols/clients/http';
export type { HttpRawResult } from './protocols/clients/http';
export { defineHttpContract } from './protocols/contracts/http';
export type {
  ClientBinding,
  Selected,
  SourceBinding,
  ValueBinding,
} from './runtime/environment/types';
export type { Dependency } from './runtime/resources';
export type { ManifestOperation, ManifestService } from './runtime/environment/clients/manifest';
export type { Input } from './runtime/resources';
