/** One process using the shared store; it reports on stdout and is told to go on stdin. */
import { createInterface } from 'node:readline';
import { Effect, Schema } from 'effect';
import { open } from '../../../../src/infrastructure/components/cache/operations';
import { acquire } from '../../../../src/infrastructure/components/cache/resolve';
import { cache } from '../../../../src/infrastructure/components/operations';
import { httpArtifacts } from '../../../../src/infrastructure/components/sources/http';
import type { Component } from '../../../../src/infrastructure/components/model';

const decode = Schema.decodeUnknownSync(
  Schema.Struct({
    action: Schema.Literals(['pull', 'hold', 'die-after-publish']),
    cwd: Schema.String,
    url: Schema.String,
    manifest: Schema.Struct({
      version: Schema.String,
      license: Schema.String,
      notices: Schema.Array(Schema.String),
      files: Schema.Array(Schema.String),
      entry: Schema.String,
    }),
  }),
);

const input = decode(JSON.parse(process.argv[2] ?? ''));
const say = (line: string) => process.stdout.write(`${line}\n`);
const lines = createInterface({ input: process.stdin });
const told = () => new Promise<void>((resolve) => lines.once('line', () => resolve()));

const component: Component = {
  id: 'demo',
  source: httpArtifacts(input.url),
  manifest: input.manifest,
};
const options = {
  cwd: input.cwd,
  components: [component],
  onEvent: ({ type }: { type: string }) => {
    say(type);
    if (type === 'installed' && input.action === 'die-after-publish')
      process.kill(process.pid, 'SIGKILL');
  },
};

async function hold() {
  const program = Effect.gen(function* () {
    const [resolution] = yield* open(options);
    if (!resolution) return;
    yield* acquire(resolution);
    say('held');
    yield* Effect.promise(told);
  });
  await Effect.runPromise(Effect.scoped(program));
}

const go = told();
say('ready');
await go;
if (input.action === 'hold') await hold();
else say(`result ${JSON.stringify(await cache.pull(options))}`);
lines.close();
