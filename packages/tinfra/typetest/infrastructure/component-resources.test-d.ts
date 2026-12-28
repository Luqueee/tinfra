import { defineComponent, defineComponentResource, localFiles } from '../../src';
import { redisDriver, ref, tinfra } from '../../src';

const component = defineComponent({
  id: 'queue',
  source: localFiles(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
});

const queue = defineComponentResource({
  name: 'queue',
  component,
  outputs: ['url', 'token'],
  keyValueDriver: redisDriver,
});

export async function infersOutputsAndClient(): Promise<void> {
  await using env = await tinfra.bind('queue', queue, { store: true }).start(['queue']);
  const outputs: readonly string[] = [env.queue.url, env.queue.token];
  const value: string | undefined = await env.queue.client.get('key');
  // @ts-expect-error -- not a declared output
  String([outputs, value, env.queue.port]);
}

// @ts-expect-error -- not a declared output
void ref(queue, 'port');

// @ts-expect-error -- a container option a component resource does not have
defineComponentResource({ name: 'queue', component, outputs: ['url'], image: 'redis:7' });
