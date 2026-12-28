import { cache, defineComponent, localFiles } from 'tinfra';
import { defineComponentResource, projectComponents } from 'tinfra';
import { runComponentResourceConformance, tinfra } from 'tinfra';
import type {
  ComponentEntryContext,
  ComponentEntryResult,
  ComponentReady,
  ComponentResource,
  ComponentResourceConfig,
  ComponentResourceConformanceCheck,
  ComponentResourceConformanceOptions,
  ComponentResourceOptions,
  ProjectComponentsOptions,
} from 'tinfra';
import type {
  defineComponentResource as KitDefineComponentResource,
  projectComponents as KitProjectComponents,
  runComponentResourceConformance as KitRunComponentResourceConformance,
  ComponentEntryContext as KitComponentEntryContext,
  ComponentEntryResult as KitComponentEntryResult,
  ComponentReady as KitComponentReady,
  ComponentResource as KitComponentResource,
  ComponentResourceConfig as KitComponentResourceConfig,
  ComponentResourceConformanceCheck as KitComponentResourceConformanceCheck,
  ComponentResourceConformanceOptions as KitComponentResourceConformanceOptions,
  ComponentResourceOptions as KitComponentResourceOptions,
  ProjectComponentsOptions as KitProjectComponentsOptions,
} from '@tinfra/kit';

const component = defineComponent({
  id: 'service',
  source: localFiles(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
});

const options: ComponentResourceOptions<'url'> = { name: 'service', component, outputs: ['url'] };
const service: ComponentResource<'url'> = defineComponentResource(options);
const config: ComponentResourceConfig = service.config;
const ready: ComponentReady = config.ready;

export async function serve(context: ComponentEntryContext): Promise<ComponentEntryResult> {
  context.signal.throwIfAborted();
  return { outputs: { url: `${ready.type}:${context.directory}` } };
}

export async function preload(selection: ProjectComponentsOptions): Promise<void> {
  await cache.pull({ components: await projectComponents(selection) });
  await using env = await tinfra.bind('service', service).start(['service']);
  const url: string = env.service.url;
  await fetch(url);
}

const conformance: ComponentResourceConformanceOptions = { resource: () => service };
export const serviceChecks: readonly ComponentResourceConformanceCheck[] =
  runComponentResourceConformance(conformance);

export type KitServiceExports = [
  typeof KitDefineComponentResource,
  typeof KitProjectComponents,
  typeof KitRunComponentResourceConformance,
  KitComponentEntryContext,
  KitComponentEntryResult,
  KitComponentReady,
  KitComponentResource<'url'>,
  KitComponentResourceConfig,
  KitComponentResourceConformanceCheck,
  KitComponentResourceConformanceOptions,
  KitComponentResourceOptions<'url'>,
  KitProjectComponentsOptions,
];
