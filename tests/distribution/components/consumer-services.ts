import { tinfra } from 'tinfra';
import {
  defineComponent,
  componentSources,
  defineComponentResource,
  conformance,
} from 'tinfra/adapters';
import type {
  ComponentEntryContext,
  ComponentEntryResult,
  ComponentResourceOptions,
} from 'tinfra/adapters';
import { cache, components } from 'tinfra/project';
import type { ProjectComponentsOptions } from 'tinfra/project';
import type {
  components as KitComponents,
  ProjectComponentsOptions as KitProjectComponentsOptions,
} from '@tinfra/kit';

const component = defineComponent({
  id: 'service',
  source: componentSources.local(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
});

const options: ComponentResourceOptions<'url'> = { name: 'service', component, outputs: ['url'] };
const service = defineComponentResource(options);
const ready = service.config.ready;

export async function serve(context: ComponentEntryContext): Promise<ComponentEntryResult> {
  context.signal.throwIfAborted();
  const kind = 'type' in ready ? ready.type : ready.all ? 'all' : 'any';
  return { outputs: { url: `${kind}:${context.directory}` } };
}

export async function preload(selection: ProjectComponentsOptions): Promise<void> {
  await cache.pull({ components: await components.project(selection) });
  await using env = await tinfra.bind('service', service).start({ needs: ['service'] });
  const url: string = env.values.service.url;
  await fetch(url);
}

export const serviceChecks = conformance.componentResource({ resource: () => service });

export type KitServiceExports = [typeof KitComponents.project, KitProjectComponentsOptions];
