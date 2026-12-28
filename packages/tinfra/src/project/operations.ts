import type { Component } from '../infrastructure/components';
import type { WebContract } from '../protocols/contracts/web';
import type { WebDiscoveryResult } from '../sources/core';
import type { LoadComponentsOptions, ProjectComponentsOptions } from './config';
import type {
  CheckedProject,
  CommandOptions,
  GeneratedProject,
  MissingBinary,
} from './config/options';

export type { CheckedProject, ConsentNotice, GeneratedProject } from './config/options';
export type GenerationOptions = Pick<
  CommandOptions,
  'cwd' | 'project' | 'type' | 'output' | 'generate' | 'signal' | 'onWebConsent'
>;
export type TestOptions = GenerationOptions &
  Pick<
    CommandOptions,
    | 'runner'
    | 'files'
    | 'only'
    | 'logs'
    | 'onProgress'
    | 'onStart'
    | 'onReady'
    | 'onWaitForKept'
    | 'onWarning'
    | 'onOutput'
  >;
export type SelectionOptions = Pick<CommandOptions, 'cwd' | 'project' | 'signal'>;
export type CleanupOptions = SelectionOptions;
export type DoctorOptions = Pick<CommandOptions, 'cwd' | 'project' | 'only' | 'signal'>;
export type IntrospectionOptions = SelectionOptions & {
  readonly name: string;
  readonly check: boolean;
};
export interface ComposeOptions {
  readonly cwd?: string;
  readonly name: string;
  readonly files: readonly string[];
  readonly check: boolean;
  readonly output?: string;
  readonly signal?: AbortSignal;
}

export type { LoadComponentsOptions, ProjectComponentsOptions } from './config';

// Operations load on demand so importing the project API does not require optional feature packages.

export async function loadComponents(
  options: LoadComponentsOptions,
): Promise<readonly Component[]> {
  return (await import('./config')).loadComponents(options);
}

/**
 * The components that the bindings of the project run, each once, to preload them with
 * `cache.pull({ components })`. Loads `tinfra.config.ts`; starts and fetches nothing.
 *
 * @throws For an unknown binding, or components that one `cache.pull` could not tell apart.
 */
export async function projectComponents(
  options: ProjectComponentsOptions = {},
): Promise<readonly Component[]> {
  return (await import('./maintenance')).projectComponents(options);
}
export async function generateProjects(
  options: GenerationOptions = {},
): Promise<readonly GeneratedProject[]> {
  return (await import('./generation')).generateProjects(options);
}
export async function checkProjects(
  options: GenerationOptions = {},
): Promise<readonly CheckedProject[]> {
  return (await import('./generation')).checkProjects(options);
}
export async function testProjects(options: TestOptions = {}): Promise<void> {
  return (await import('./test-run')).testProjects(options);
}
export async function cleanProjects(options: CleanupOptions = {}): Promise<readonly string[]> {
  return (await import('./maintenance')).cleanProjects(options);
}
export async function doctorProjects(
  options: DoctorOptions = {},
): Promise<readonly MissingBinary[]> {
  return (await import('./maintenance')).doctorProjects(options);
}
export async function introspectProject(options: IntrospectionOptions): Promise<string> {
  return (await import('./maintenance')).introspectProject(options);
}
export async function composeInfra(options: ComposeOptions): Promise<string> {
  return (await import('./generation')).composeInfra(options);
}
type WebDiscoveryReport = Pick<WebDiscoveryResult, 'level' | 'diagnostics' | 'conflicts'> & {
  readonly routeEvidence: NonNullable<WebContract['routeEvidence']>;
};
export async function discoverWeb(cwd: string, signal: AbortSignal): Promise<WebDiscoveryReport> {
  return (await import('./observation')).discoverWeb(cwd, signal);
}
