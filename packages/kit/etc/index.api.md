# Public API: @tinfra/kit

<!-- Changes require maintainer review. -->

## Exports

```text
export type { AddChoice } from 'tinfra/project';

export type { AddDecision } from 'tinfra/project';

export type { AddEvent } from 'tinfra/project';

export type { AddOptions } from 'tinfra/project';

export type { AddPort } from 'tinfra/project';

export { addProject } from 'tinfra/project';

export type { AddQuestion } from 'tinfra/project';

export type { AddResult } from 'tinfra/project';

export type { Binding } from 'tinfra/project';

export { cache } from 'tinfra/project';

export type { CacheCleanup } from 'tinfra/project';

export type { CacheEntry } from 'tinfra/project';

export type { CacheOptions } from 'tinfra/project';

export type { CheckedProject } from 'tinfra/project';

export { checkProjects } from 'tinfra/project';

export { cleanProjects } from 'tinfra/project';

export type { CleanupOptions } from 'tinfra/project';

export { ComponentError } from 'tinfra/project';

export type { ComponentErrorCode } from 'tinfra/project';

export type { ComponentEvent } from 'tinfra/project';

export type { ComponentManifest } from 'tinfra/project';

export type { ComponentOptions } from 'tinfra/project';

export type { ComponentPackage } from 'tinfra/project';

export { components } from 'tinfra/project';

export { composeInfra } from 'tinfra/project';

export type { ComposeOptions } from 'tinfra/project';

export type { ProjectContainerSpec as ContainerSpec } from 'tinfra/project';

export { createDemo } from 'tinfra/project';

export type { DatabaseSpec } from 'tinfra/project';

export type { DemoManager } from 'tinfra/project';

export type { DemoOptions } from 'tinfra/project';

export type { DemoResult } from 'tinfra/project';

export { discoverWeb } from 'tinfra/project';

export type { DoctorOptions } from 'tinfra/project';

export { doctorProjects } from 'tinfra/project';

export type { Facts } from 'tinfra/project';

export type { GeneratedProject } from 'tinfra/project';

export { generateProjects } from 'tinfra/project';

export type { GenerationOptions } from 'tinfra/project';

export { inspect } from 'tinfra/project';

export type { InspectOptions } from 'tinfra/project';

export type { IntrospectionOptions } from 'tinfra/project';

export { introspectProject } from 'tinfra/project';

export type { LoadComponentsOptions } from 'tinfra/project';

export { manifest } from 'tinfra/project';

export type { Manifest } from 'tinfra/project';

export type { ManifestBuilder } from 'tinfra/project';

export type { Problem } from 'tinfra/project';

export type { ProjectComponentsOptions } from 'tinfra/project';

export { ProjectError } from 'tinfra/project';

export type { ProjectReady as Ready } from 'tinfra/project';

export type { ProjectRef as Ref } from 'tinfra/project';

export type { Secret } from 'tinfra/project';

export type { ServiceSpec } from 'tinfra/project';

export type { Start } from 'tinfra/project';

export type { TestOptions } from 'tinfra/project';

export { testProjects } from 'tinfra/project';

export { validate } from 'tinfra/project';

export type { Value } from 'tinfra/project';

export { workspace } from 'tinfra/project';

export type { WorkspaceProject } from 'tinfra/project';

export { write } from 'tinfra/project';

export type { WriteOptions } from 'tinfra/project';

export type { WriteResult } from 'tinfra/project';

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
