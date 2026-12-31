import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  BuildOptions,
  BuildSpec,
  ContainerRuntime,
  ContainerSpec,
} from '../../../../src/runtime/resources/containers';
import { withSession } from '../../../../src/runtime/execution';
import { container } from '../../../../src/runtime/resources/providers';
import type { ProgressEvent } from '../../../../src/runtime/resources';

function platform(build: (spec: BuildSpec, options: BuildOptions) => Promise<string>) {
  const built: BuildSpec[] = [];
  const started: ContainerSpec[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      started.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: { 3000: 49200 },
        exec: async () => ({ exitCode: 0, stdout: '' }),
        logs: async () => '',
        remove: async () => {},
      };
    },
    async build(spec, options) {
      built.push(spec);
      return build(spec, options);
    },
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  return { runtime, built, started };
}

const app = (build: BuildSpec) =>
  container({
    build,
    endpoints: { url: { protocol: 'http', port: 3000 } },
    ready: { type: 'exec', command: ['true'], timeoutMs: 1000 },
  });

// The types forbid these calls, so they go through `Reflect.apply`.
const call = (options: object) => () => {
  Reflect.apply(container, undefined, [options]);
};

describe('container built from a Dockerfile', () => {
  it('builds first, then runs the built image without pulling it', async () => {
    const { runtime, built, started } = platform(async () => 'tinfra-build:abc');
    await withSession({ app: app({ context: 'services/api', target: 'prod' }) }, async () => {}, {
      capabilities: { containers: runtime },
    });
    expect(built).toEqual([{ context: resolve('services/api'), target: 'prod' }]);
    expect(started[0]).toMatchObject({ image: 'tinfra-build:abc', pull: 'never', ports: [3000] });
  });

  it('reports the build to the session: the steps, and the builder lines as details', async () => {
    const { runtime } = platform(async (_spec, { onProgress }) => {
      onProgress?.('#1 [1/2] FROM busybox');
      onProgress?.('#2 [2/2] RUN true');
      return 'tinfra-build:abc';
    });
    const events: ProgressEvent[] = [];
    await withSession({ app: app({ context: '.' }) }, async () => {}, {
      capabilities: { containers: runtime },
      onProgress: (event) => events.push(event),
    });
    expect(events.map((event) => [event.resource, event.detail === true, event.message])).toEqual([
      ['app', false, expect.stringContaining('Building app')],
      ['app', true, '#1 [1/2] FROM busybox'],
      ['app', true, '#2 [2/2] RUN true'],
      ['app', false, expect.stringMatching(/^Built app in \d+\.\d s$/)],
    ]);
  });

  it('fails with the builder output and starts nothing when the build fails', async () => {
    const { runtime, started } = platform(async () =>
      Promise.reject(new Error('Docker build failed\nRUN exit 1')),
    );
    const error = await withSession({ app: app({ context: '.' }) }, async () => {}, {
      capabilities: { containers: runtime },
    }).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain('RUN exit 1');
    expect(started).toHaveLength(0);
  });

  it('needs exactly one of image and build, and no pull policy with build', () => {
    expect(call({ image: 'x', build: { context: '.' } })).toThrow('exactly one of image and build');
    expect(call({})).toThrow('exactly one of image and build');
    expect(call({ build: { context: '.' }, pull: 'always' })).toThrow('pull applies to an image');
  });
});
