import type { tinfra } from 'tinfra';
import type {
  web,
  BrowserMetadata,
  WebContract,
  WebResult,
  WebClient,
  WebNavigation,
  WebShape,
  WebView,
  WebWait,
} from 'tinfra/protocols';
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
  ExchangeCapture,
  ExchangeLimits,
  ExchangeListener,
  ExchangeSlot,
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

type DistributionModel = {
  readonly home: {
    readonly elements: {
      readonly login: { readonly locator: { readonly by: 'role'; readonly role: 'button' } };
    };
  };
};
type Home = WebView<unknown, DistributionModel, 'home'>;

export type WebClientExports = [
  Assert<Equal<Parameters<typeof web.bind<string>>[0]['name'], string>>,
  Assert<Equal<keyof WebClient<string, DistributionModel>, 'open' | typeof Symbol.asyncDispose>>,
  Assert<Equal<Home['ui']['login'] extends { click(): Promise<void> } ? true : false, true>>,
  Assert<Equal<'fill' extends keyof Home['ui']['login'] ? true : false, false>>,
  Assert<Equal<DistributionModel extends WebShape ? true : false, true>>,
  Assert<Equal<NonNullable<Parameters<Home['ui']['login']['waitFor']>[0]>, WebWait>>,
  Assert<Equal<keyof WebNavigation, 'timeoutMs' | 'signal'>>,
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

type Created = WebResult<{
  readonly method: 'POST';
  readonly path: '/orders';
  readonly responses: { readonly 201: undefined; readonly 409: undefined };
}>;
export type WebExchangeExports = [
  Assert<Equal<Created['status'], 201 | 409>>,
  Assert<
    Equal<Extract<Created, { networkStatus: undefined }>['source'], 'cache' | 'service-worker'>
  >,
  Assert<Equal<BrowserMetadata['status'], number>>,
  Assert<Equal<NonNullable<WebPage['exchanges']>, ExchangeCapture>>,
  Assert<Equal<Parameters<ExchangeCapture['arm']>, [ExchangeListener, ExchangeLimits]>>,
  Assert<Equal<ReturnType<ExchangeListener['started']>, ExchangeSlot | undefined>>,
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
