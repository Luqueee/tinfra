import { withSession } from '../../../../src/runtime/execution';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';
import type { redis } from '../../../../src/infrastructure/resources';

/** Starts a resource of the Redis protocol against a fake container runtime and returns what it asked for. */
export async function start(resource: typeof redis, options?: Parameters<typeof redis>[0]) {
  const specs: ContainerSpec[] = [];
  const execs: (readonly string[])[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      specs.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: { 6379: 49300 },
        async exec(command) {
          execs.push(command);
          return { exitCode: 0, stdout: '' };
        },
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  const outputs = await withSession({ cache: resource(options) }, async (s) => s.outputs.cache, {
    capabilities: { containers: runtime },
  });
  return { outputs, spec: specs[0], exec: execs[0] };
}
