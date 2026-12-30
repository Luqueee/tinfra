import type { tinfra, webClient, WebModels } from 'tinfra';
import type { WebContract, WebClient, WebClientPage } from 'tinfra/protocols';
import type {
  generateWebModel,
  artifacts,
  ArtifactInputs,
  resolveWebDiscovery,
  StartPlan,
  StartPlanResult,
  WebDiscoveryResult,
} from 'tinfra/codegen';
import type {
  contracts,
  FrontendAdapter,
  ProjectFilesPort,
  WebDiscoveryAdapter,
  WebDiscoveryContext,
  GeneratorCapability,
  GeneratorContext,
  GeneratorPlan,
  sourceAdapters,
  WebDriver,
  WebPage,
} from 'tinfra/adapters';
import type { ServiceSpec } from '@tinfra/kit';

declare module 'tinfra' {
  interface WebModels {
    distributionFixture: { readonly home: { readonly elements: { readonly login: {} } } };
  }
}

type Equal<TActual, TExpected> = 0 extends 1 & TActual
  ? false
  : [TActual] extends [TExpected]
    ? [TExpected] extends [TActual]
      ? true
      : false
    : false;
type Assert<TValue extends true> = TValue;

export type WebModelExports = [
  Assert<Equal<ReturnType<typeof contracts.decodeWeb>, WebContract>>,
  Assert<Equal<WebContract['protocol'], 'web'>>,
  Assert<Equal<WebContract['pages'][number]['path'], string>>,
  Assert<Equal<ReturnType<typeof generateWebModel>, ArtifactInputs>>,
  Assert<Equal<Parameters<typeof generateWebModel>[0]['bytes'], Uint8Array>>,
  Assert<Equal<Parameters<typeof artifacts.plan>[0], ArtifactInputs>>,
  Assert<Equal<ReturnType<typeof artifacts.plan>, Promise<readonly string[]>>>,
];

export type WebClientExports = [
  Assert<
    Equal<Parameters<typeof webClient<'distributionFixture'>>[0]['model'], 'distributionFixture'>
  >,
  Assert<Equal<Parameters<typeof webClient<'distributionFixture'>>[0]['root'], URL>>,
  Assert<Equal<WebModels['distributionFixture']['home']['elements'], { readonly login: {} }>>,
  Assert<
    Equal<
      ReturnType<WebClient<WebModels['distributionFixture']>['open']>,
      Promise<WebClientPage<'login'>>
    >
  >,
  Assert<Equal<Parameters<WebClientPage<'login'>['fill']>, [element: 'login', value: string]>>,
  Assert<Equal<ReturnType<WebClientPage<'login'>['text']>, Promise<string>>>,
];
export type WebDiscoveryExports = [
  Assert<Equal<ReturnType<typeof resolveWebDiscovery>, Promise<WebDiscoveryResult>>>,
  Assert<
    Equal<ReturnType<typeof sourceAdapters.nextAppRouter>, WebDiscoveryAdapter & FrontendAdapter>
  >,
  Assert<
    Equal<ReturnType<typeof sourceAdapters.reactRouter>, WebDiscoveryAdapter & FrontendAdapter>
  >,
  Assert<Equal<ReturnType<FrontendAdapter['planStart']>, StartPlanResult>>,
  Assert<Equal<Extract<StartPlanResult, { ok: true }>['plan'], StartPlan>>,
  Assert<Equal<NonNullable<WebDiscoveryContext['files']>, ProjectFilesPort>>,
  Assert<Equal<ProjectFilesPort['paths'], readonly string[]>>,
  Assert<Equal<ReturnType<ProjectFilesPort['read']>, Promise<string | undefined>>>,
  Assert<Equal<ReturnType<ProjectFilesPort['skipped']>, readonly string[]>>,
  Assert<
    Equal<
      ReturnType<NonNullable<ProjectFilesPort['readInstalledManifest']>>,
      Promise<string | undefined>
    >
  >,
  Assert<Equal<Parameters<WebDiscoveryAdapter['detect']>[0], WebDiscoveryContext>>,
];
export type WebGenerationPorts = [
  Assert<Equal<ReturnType<typeof tinfra.generators>, readonly GeneratorCapability[]>>,
  Assert<Equal<Parameters<GeneratorCapability['plan']>, [context: GeneratorContext]>>,
  Assert<Equal<ReturnType<GeneratorCapability['plan']>, Promise<GeneratorPlan>>>,
  Assert<Equal<ReturnType<GeneratorPlan['write']>, Promise<readonly string[]>>>,
  Assert<Equal<GeneratorPlan['stale'], readonly string[]>>,
  Assert<Equal<GeneratorContext['signal'], AbortSignal>>,
  Assert<
    Equal<
      ReturnType<NonNullable<ReturnType<typeof tinfra.webBinding>>['containsProtected']>,
      boolean
    >
  >,
  Assert<Equal<NonNullable<ServiceSpec['webClient']>['driver'], 'playwright' | 'puppeteer'>>,
];

type ObservationOptions = Parameters<typeof sourceAdapters.observeWeb>[1];
export type WebObservationExports = [
  Assert<Equal<Parameters<typeof sourceAdapters.observeWeb>[0], WebDriver>>,
  Assert<Equal<ReturnType<typeof sourceAdapters.observeWeb>, WebDiscoveryAdapter>>,
  Assert<Equal<Parameters<WebPage['enumerate']>[0]['elements'], number>>,
  Assert<Equal<Awaited<ReturnType<WebPage['enumerate']>>['links'], readonly string[]>>,
  Assert<
    Equal<
      Parameters<ObservationOptions['consent']>[0]['limits'],
      Required<NonNullable<ObservationOptions['limits']>>
    >
  >,
];
