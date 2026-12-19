import { expect, it } from 'vitest';
import { runWorkspaceRuntimeConformance } from '../../../src';
import type { WorkspaceRuntime } from '../../../src';

function runtime(options: {
  sharedPort?: boolean;
  ignoresCancellation?: boolean;
  remoteHttp?: boolean;
}) {
  let next = 4000;
  const fake: WorkspaceRuntime<null> = {
    kind: 'fake',
    async connect() {
      return {
        async acquire(_spec, { signal }) {
          if (!options.ignoresCancellation) signal.throwIfAborted();
          const port = options.sharedPort ? 4000 : next++;
          return {
            failed: new Promise<never>(() => {}),
            ready: async () => ({
              url: `${options.remoteHttp ? 'http://sandbox.example.dev' : 'http://127.0.0.1'}:${port}`,
            }),
            release: async () => {},
          };
        },
        close: async () => {},
      };
    },
  };
  return fake;
}

async function failures(target: WorkspaceRuntime<null>): Promise<string[]> {
  const names: string[] = [];
  for (const check of runWorkspaceRuntimeConformance(target, { spec: null }))
    await check.run().catch(() => names.push(check.name));
  return names;
}

it('accepts a runtime that honors the contract', async () => {
  expect(await failures(runtime({}))).toEqual([]);
});

it('rejects concurrent workspaces that share an endpoint', async () => {
  expect(await failures(runtime({ sharedPort: true }))).toEqual([
    'gives concurrent workspaces of one connection distinct endpoints',
  ]);
});

it('rejects a runtime that starts workspaces after cancellation', async () => {
  expect(await failures(runtime({ ignoresCancellation: true }))).toEqual([
    'refuses to acquire once cancelled',
  ]);
});

it('rejects an endpoint Tinfra would refuse to probe', async () => {
  expect(await failures(runtime({ remoteHttp: true }))).toContain(
    'serves an endpoint Tinfra accepts and releases the workspace',
  );
});
