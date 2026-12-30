export {
  checkProjects,
  cleanProjects,
  composeInfra,
  discoverWeb,
  doctorProjects,
  generateProjects,
  introspectProject,
  testProjects,
} from './operations';
export type {
  CheckedProject,
  CleanupOptions,
  ComposeOptions,
  DoctorOptions,
  GeneratedProject,
  GenerationOptions,
  IntrospectionOptions,
  LoadComponentsOptions,
  ProjectComponentsOptions,
  SelectionOptions,
  TestOptions,
} from './operations';
export { inspect, ProjectError, validate, workspace, write } from './setup';
export { addProject, createDemo } from './setup';
export type {
  AddChoice,
  AddDecision,
  AddEvent,
  AddOptions,
  AddPort,
  AddQuestion,
  AddResult,
  DemoManager,
  DemoOptions,
  DemoResult,
  Binding,
  ContainerSpec as ProjectContainerSpec,
  DatabaseSpec,
  Facts,
  InspectOptions,
  Manifest,
  ManifestBuilder,
  Problem,
  Ready as ProjectReady,
  Ref as ProjectRef,
  Secret,
  ServiceSpec,
  Start,
  Value,
  WorkspaceProject,
  WriteOptions,
  WriteResult,
} from './setup';
export { cache, ComponentError } from '../infrastructure/components';
export type {
  CacheCleanup,
  CacheEntry,
  CacheOptions,
  ComponentErrorCode,
  ComponentEvent,
  ComponentManifest,
  ComponentOptions,
  ComponentPackage,
} from '../infrastructure/components';
export type { Environment } from '../runtime/resources';
export type { Host, Scope, SessionScope, SuiteScope } from '../runtime/environment';
export type { Session, SessionOptions } from '../runtime/execution';
export type { IntrospectOptions, IntrospectResult } from '../runtime/environment/introspect';
export { components } from './groups';
export { infra } from './generation/compose-adapter';
export { manifest } from './setup';
export type {
  BuiltComponent,
  CacheCheck,
  CachePruneOptions,
  CachePullOptions,
  CacheRemoveOptions,
  CacheSkipped,
  CachedComponent,
  LockedComponent,
  PackedComponent,
} from '../infrastructure/components';
export type { Fork, MissingBinary } from '../runtime/resources';
export type { PortSetting, Untrusted, WebClientSpec } from './setup';
export type { WebBindingMetadata } from '../runtime/environment/types';
export type { Kind } from './setup';
