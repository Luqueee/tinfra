# Public API: @tinfra/kit

<!-- Changes require maintainer review. -->

## Exports

```text
export type { AddChoice } from 'tinfra';

export type { AddDecision } from 'tinfra';

export type { AddEvent } from 'tinfra';

export type { AddOptions } from 'tinfra';

export type { AddPort } from 'tinfra';

export { addProject } from 'tinfra';

export type { AddQuestion } from 'tinfra';

export type { AddResult } from 'tinfra';

export type { Binding } from 'tinfra';

export type { BuiltComponent } from 'tinfra';

export { cache } from 'tinfra';

export type { CacheCheck } from 'tinfra';

export type { CacheCleanup } from 'tinfra';

export type { CachedComponent } from 'tinfra';

export type { CacheEntry } from 'tinfra';

export type { CacheOptions } from 'tinfra';

export type { CachePruneOptions } from 'tinfra';

export type { CachePullOptions } from 'tinfra';

export type { CacheRemoveOptions } from 'tinfra';

export type { CacheSkipped } from 'tinfra';

export type { CheckedProject } from 'tinfra';

export { checkProjects } from 'tinfra';

export { cleanProjects } from 'tinfra';

export type { CleanupOptions } from 'tinfra';

export type { Component } from 'tinfra';

export type { ComponentArtifact } from 'tinfra';

export type { ComponentConformanceCheck } from 'tinfra';

export type { ComponentConformanceOptions } from 'tinfra';

export type { ComponentDeclaration } from 'tinfra';

export type { ComponentDescriptor } from 'tinfra';

export type { ComponentEntryContext } from 'tinfra';

export type { ComponentEntryResult } from 'tinfra';

export { ComponentError } from 'tinfra';

export type { ComponentErrorCode } from 'tinfra';

export type { ComponentEvent } from 'tinfra';

export type { ComponentFile } from 'tinfra';

export type { ComponentManifest } from 'tinfra';

export type { ComponentManifestFile } from 'tinfra';

export type { ComponentOptions } from 'tinfra';

export type { ComponentPackage } from 'tinfra';

export type { ComponentReady } from 'tinfra';

export type { ComponentResource } from 'tinfra';

export type { ComponentResourceConfig } from 'tinfra';

export type { ComponentResourceConformanceCheck } from 'tinfra';

export type { ComponentResourceConformanceOptions } from 'tinfra';

export type { ComponentResourceOptions } from 'tinfra';

export type { ComponentRuntime } from 'tinfra';

export { components } from 'tinfra';

export type { ComponentSource } from 'tinfra';

export type { ComponentSourceConformanceOptions } from 'tinfra';

export type { ComponentSourceContext } from 'tinfra';

export { composeInfra } from 'tinfra';

export type { ComposeOptions } from 'tinfra';

export type { ConsentNotice } from 'tinfra';

export type { ProjectContainerSpec as ContainerSpec } from 'tinfra';

export { createDemo } from 'tinfra';

export type { DatabaseSpec } from 'tinfra';

export { defineComponent } from 'tinfra';

export { defineComponentResource } from 'tinfra';

export type { DemoManager } from 'tinfra';

export type { DemoOptions } from 'tinfra';

export type { DemoResult } from 'tinfra';

export { discoverWeb } from 'tinfra';

export type { DoctorOptions } from 'tinfra';

export { doctorProjects } from 'tinfra';

export type { Facts } from 'tinfra';

export type { GeneratedProject } from 'tinfra';

export { generateProjects } from 'tinfra';

export type { GenerationOptions } from 'tinfra';

export { httpArtifacts } from 'tinfra';

export type { HttpArtifactsOptions } from 'tinfra';

export type { ImageBuild } from 'tinfra';

export { inspect } from 'tinfra';

export type { InspectOptions } from 'tinfra';

export type { IntrospectionOptions } from 'tinfra';

export { introspectProject } from 'tinfra';

export { jsdelivr } from 'tinfra';

export type { Kind } from 'tinfra';

export { KitError } from 'tinfra';

export { loadComponents } from 'tinfra';

export type { LoadComponentsOptions } from 'tinfra';

export { localFiles } from 'tinfra';

export type { LockedComponent } from 'tinfra';

export type { Manifest } from 'tinfra';

export type { ManifestBuilder } from 'tinfra';

export type { MissingBinary } from 'tinfra';

export { npmRegistry } from 'tinfra';

export type { NpmRegistryOptions } from 'tinfra';

export type { PackedComponent } from 'tinfra';

export { projectPlan as plan } from 'tinfra';

export type { PortSetting } from 'tinfra';

export type { Problem } from 'tinfra';

export { projectComponents } from 'tinfra';

export type { ProjectComponentsOptions } from 'tinfra';

export type { ProjectLimits } from 'tinfra';

export type { ProjectReady as Ready } from 'tinfra';

export { projectRef as ref } from 'tinfra';

export type { ProjectRef as Ref } from 'tinfra';

export { runComponentConformance } from 'tinfra';

export { runComponentResourceConformance } from 'tinfra';

export { runComponentSourceConformance } from 'tinfra';

export { secret } from 'tinfra';

export type { Secret } from 'tinfra';

export type { ServiceSpec } from 'tinfra';

export type { Start } from 'tinfra';

export type { TestOptions } from 'tinfra';

export { testProjects } from 'tinfra';

export type { Untrusted } from 'tinfra';

export { validate } from 'tinfra';

export type { Value } from 'tinfra';

export type { WebClientSpec } from 'tinfra';

export { workspace } from 'tinfra';

export type { WorkspaceProject } from 'tinfra';

export { write } from 'tinfra';

export type { WriteOptions } from 'tinfra';

export type { WriteResult } from 'tinfra';

/** Result of comparing manifest data, not a loaded or executed configuration file. */
export interface StartPlanComparison {
    readonly differences: readonly string[];
    readonly unverifiable: readonly string[];
}

/**
 * Compares a plan with supplied service data without loading or executing `tinfra.config.ts`.
 * References, secrets and unavailable working directories are reported as unverifiable.
 * Pass `signal` to cancel.
 */
export declare function compareStartPlan(start: StartPlan, spec: ServiceSpec, projectRoot: string, options?: {
    readonly signal?: AbortSignal;
}): Promise<StartPlanComparison>;

/**
 * Converts a fixed-port start plan without running it. Both directories must exist; a cwd
 * outside the project, including through a symlink, is rejected. Pass `signal` to cancel.
 */
export declare function serviceFromStartPlan(start: StartPlan, projectRoot: string, options?: {
    readonly signal?: AbortSignal;
}): Promise<ServiceSpec>;

/** Options of {@link probe}. */
export interface ProbeOptions {
    /** Allows the probe to run what it lists. Without it, or an `allow` list that covers everything, nothing starts. */
    readonly confirm?: boolean;
    /**
     * Executables of services and images of containers that may run without `confirm`; a build is
     * `build:<context>`. The probe refuses unless every command it would run is in the list.
     */
    readonly allow?: readonly string[];
    /** Start only these bindings and what they need; by default all of them. */
    readonly only?: readonly string[];
    /** Hard limit in milliseconds; everything is stopped when it passes. Defaults to 120000. */
    readonly deadlineMs?: number;
    /** The project directory that relative paths of the manifest refer to; defaults to the working directory. */
    readonly root?: string;
    /** Where `secret()` values are read from; defaults to `process.env`. */
    readonly env?: Readonly<Record<string, string | undefined>>;
    /** Where containers run; defaults to Docker through its command line. */
    readonly capabilities?: Capabilities;
}

/** What went wrong with one binding (`*` when it is the whole probe), what to change and the end of its output. */
export interface ProbeProblem extends Problem {
    readonly name: string;
    /** The last lines the program printed, with secret values replaced by `[redacted]`. */
    readonly logTail?: string;
}

/** What {@link probe} found. */
export type ProbeResult = {
    readonly ok: true;
    readonly ready: readonly string[];
} | {
    readonly ok: false;
    readonly problems: readonly ProbeProblem[];
};

/**
 * Starts the bindings of a manifest for real, in a session of their own, and says whether each
 * became ready; when one does not, it says why in terms an agent can act on: the variables the
 * program reported missing, a port open on another address, nothing listening, or how it exited,
 * with the end of its output and secret values replaced by `[redacted]`.
 *
 * It runs project code, so it refuses to start anything unless the caller passes `confirm: true`
 * or allows every command and image it would run, and it lists exactly what it would have run. It
 * has a hard deadline, and stops and releases everything when it ends, when the process is
 * interrupted included. Services inherit the environment of this process.
 *
 * @param manifest - A manifest; an invalid one is reported as problems without starting anything.
 * @param options - Consent, which bindings, the deadline, the project root and the secrets' source.
 */
export declare function probe(manifest: Manifest, options?: ProbeOptions): Promise<ProbeResult>;
```
