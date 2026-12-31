import {
  defineComponent,
  defineComponentResource,
  componentSources,
  drivers,
} from '../../src/runtime';
import { ref, tinfra } from '../../src';

const component = defineComponent({
  id: 'queue',
  source: componentSources.local(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
});

const queue = defineComponentResource({
  name: 'queue',
  component,
  outputs: ['url', 'token'],
  keyValueDriver: drivers.redis,
});

export async function infersOutputsAndClient(): Promise<void> {
  await using lab = await tinfra.bind('queue', queue, { store: true }).start({ needs: ['queue'] });
  const outputs: readonly string[] = [lab.values.queue.url, lab.values.queue.token];
  const value: string | undefined = await lab.values.queue.client.get('key');
  // @ts-expect-error -- not a declared output
  String([outputs, value, lab.values.queue.port]);
}

// @ts-expect-error -- not a declared output
void ref(queue, 'port');

// @ts-expect-error -- a container option a component resource does not have
defineComponentResource({ name: 'queue', component, outputs: ['url'], image: 'redis:7' });

const url = { type: 'tcp' } as const;
defineComponentResource({
  name: 'queue',
  component,
  outputs: ['url'],
  ready: { any: [url, { type: 'http', path: '/' }] },
  startupTimeoutMs: 1000,
});
// @ts-expect-error -- the former name of `startupTimeoutMs`
defineComponentResource({ name: 'queue', component, outputs: ['url'], timeoutMs: 1000 });
const log = { type: 'log', matches: /up/ } as const;
// @ts-expect-error -- a component is not ready by what it prints
defineComponentResource({ name: 'queue', component, outputs: ['url'], ready: { all: [log] } });
