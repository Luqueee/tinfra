import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { external, service } from '../../../../../src/infrastructure';
import { tinfra } from '../../../../../src/runtime/environment';
import { declareValue, fromDefinition } from '../../../../../src/runtime/environment/core/state';
import type { State } from '../../../../../src/runtime/environment/core/state';

const server = fileURLToPath(new URL('server.ts', import.meta.url));

const who = () => process.pid;

/** The one configuration that the host and every worker load on their own. */
export function fixture(dir: string, delayMs = 0) {
  const running = (name: string) =>
    service({
      command: [process.execPath, server, join(dir, name)],
      env: { DELAY_MS: String(delayMs) },
      ready: { type: 'http', path: '/', timeoutMs: 20_000 },
    });
  const api = running('api');
  const own = running('own');
  const db = running('db');
  const secret = external({ token: 'private-value' });
  const project = tinfra
    .bind('api', api)
    .bind('secret', secret)
    .bind('db', db)
    .bind('own', own, { fresh: 'test' })
    .value('who', who, { scope: 'session' });
  // The same bindings as the untyped state, which is what a host is made from.
  const state: State = declareValue(
    {
      entries: new Map([
        ['api', fromDefinition(api)],
        ['secret', fromDefinition(secret)],
        ['db', fromDefinition(db)],
        ['own', fromDefinition(own, { fresh: 'test' })],
      ]),
      capabilities: {},
      generators: [],
      outputRoot: join(dir, '.tinfra'),
    },
    'who',
    who,
    { scope: 'session' },
  );
  return { project, state };
}
