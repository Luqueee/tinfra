export { addProject, checkProjects, cleanProjects, composeInfra, createDemo } from 'tinfra';
export { discoverWeb, doctorProjects, generateProjects } from 'tinfra';
export { introspectProject, testProjects } from 'tinfra';
export type { AddChoice, AddDecision, AddEvent, AddOptions, AddPort } from 'tinfra';
export type { AddQuestion, AddResult } from 'tinfra';
export type { DemoManager, DemoOptions, DemoResult } from 'tinfra';
export type { CheckedProject, CleanupOptions, ComposeOptions, ConsentNotice } from 'tinfra';
export type { DoctorOptions, GeneratedProject, GenerationOptions } from 'tinfra';
export type { IntrospectionOptions, MissingBinary, TestOptions } from 'tinfra';
export { KitError } from 'tinfra';
export { validate } from 'tinfra';
export { inspect } from 'tinfra';
export type {
  Facts,
  InspectOptions,
  Kind,
  PortSetting,
  ProjectLimits,
  Start,
  Untrusted,
} from 'tinfra';
export { projectPlan as plan, projectRef as ref, secret } from 'tinfra';
export { compareStartPlan, probe, serviceFromStartPlan } from './probe';
export type { ProbeOptions, ProbeProblem, ProbeResult, StartPlanComparison } from './probe';
export type {
  Binding,
  ProjectContainerSpec as ContainerSpec,
  DatabaseSpec,
  ImageBuild,
  Manifest,
  ManifestBuilder,
  Problem,
  ProjectReady as Ready,
  ProjectRef as Ref,
  Secret,
  ServiceSpec,
  Value,
  WebClientSpec,
} from 'tinfra';
export { ComponentError, components, defineComponent, loadComponents, localFiles } from 'tinfra';
export { cache, httpArtifacts, jsdelivr, npmRegistry } from 'tinfra';
export type { HttpArtifactsOptions, NpmRegistryOptions } from 'tinfra';
export type { CacheCheck, CacheCleanup, CachedComponent, CacheEntry } from 'tinfra';
export type { CacheOptions, CachePruneOptions, CachePullOptions } from 'tinfra';
export type { CacheRemoveOptions, CacheSkipped, ComponentDescriptor } from 'tinfra';
export type { LoadComponentsOptions } from 'tinfra';
export { runComponentConformance, runComponentSourceConformance } from 'tinfra';
export type { Component, ComponentArtifact, ComponentDeclaration, ComponentFile } from 'tinfra';
export type { ComponentPackage, ComponentRuntime, ComponentSource } from 'tinfra';
export type { ComponentSourceContext } from 'tinfra';
export type { ComponentErrorCode, ComponentEvent, ComponentManifest } from 'tinfra';
export type { ComponentManifestFile } from 'tinfra';
export type { ComponentOptions, BuiltComponent, LockedComponent, PackedComponent } from 'tinfra';
export type {
  ComponentConformanceCheck,
  ComponentConformanceOptions,
  ComponentSourceConformanceOptions,
} from 'tinfra';
export {
  defineComponentResource,
  projectComponents,
  runComponentResourceConformance,
} from 'tinfra';
export type { ComponentEntryContext, ComponentEntryResult, ComponentReady } from 'tinfra';
export type { ComponentResource, ComponentResourceConfig, ComponentResourceOptions } from 'tinfra';
export type {
  ComponentResourceConformanceCheck,
  ComponentResourceConformanceOptions,
  ProjectComponentsOptions,
} from 'tinfra';
export { workspace, write } from 'tinfra';
export type { WorkspaceProject, WriteOptions, WriteResult } from 'tinfra';
