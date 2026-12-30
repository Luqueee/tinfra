import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runComponentSourceConformance } from '../../../../src/infrastructure/components';
import {
  jsdelivr,
  jsdelivrSource,
} from '../../../../src/infrastructure/components/sources/jsdelivr';
import { context, read, send, serve } from './server';

const bytes = Buffer.from('export default 1;\n');
let server: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  server = await serve((path, response) =>
    path === '/npm/@scope/pkg@1.2.3/dist/index.js'
      ? send(response, 200, bytes)
      : send(response, 404),
  );
});
afterAll(() => server.close());

const artifact = { name: '@scope/pkg@1.2.3/dist/index.js' };

describe('jsdelivr', () => {
  it('passes the source conformance', async () => {
    const source = jsdelivrSource(`${server.origin}/npm`);
    const options = { artifact, bytes, missing: { name: 'pkg@1.2.3/none.js' } };
    for (const check of runComponentSourceConformance(source, options)) await check.run();
  });

  it('requests only published files of an exact version', async () => {
    const source = jsdelivr();
    const rejected = [
      'pkg/index.js',
      'pkg@latest/index.js',
      'pkg@^1.2.3/index.js',
      'pkg@1.2/index.js',
      'pkg@1.2.3',
      'pkg@1.2.3/',
      'pkg@1.2.3/+esm',
      'pkg@1.2.3/dist/+esm',
      'pkg@1.2.3/dist/index.min.js',
      'pkg@1.2.3/style.MIN.css',
      'pkg@1.2.3/../other@1.0.0/index.js',
    ];
    for (const name of rejected)
      await expect(source.fetch({ name }, context()), name).rejects.toMatchObject({
        code: 'input-failed',
      });
  });

  it('points a minified file to componentSources.npm', async () => {
    const pending = jsdelivr().fetch({ name: 'pkg@1.2.3/a.min.js' }, context());
    await expect(pending).rejects.toThrow('use componentSources.npm');
  });

  it('asks the CDN for the named file', async () => {
    const source = jsdelivrSource(`${server.origin}/npm`);
    expect(await read(await source.fetch(artifact, context()))).toEqual(bytes);
  });
});
