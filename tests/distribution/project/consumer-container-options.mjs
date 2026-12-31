import assert from 'node:assert/strict';
import { tinfra } from 'tinfra';
import { container, external } from 'tinfra/resources';

// The options no engine should receive are refused.
const url = { protocol: 'http', port: 80 };
assert.throws(
  () =>
    container({
      image: 'x',
      endpoints: { url },
      ready: { any: [{ type: 'tcp' }, { all: [] }] },
    }),
  { code: 'invalid_options' },
);
assert.throws(
  () => container({ image: 'x', network: 'host', endpoints: { url: { ...url, hostPort: 80 } } }),
  /hostPort/,
);
assert.throws(
  () => container({ image: 'x', mounts: [{ type: 'volume', target: 'b' }] }),
  /absolute path/,
);
assert.throws(() => container({ image: 'x', capAdd: ['--privileged'] }), /capability name/);
assert.throws(() => container({ image: 'x', port: 80 }), /does not take "port"/);

// A borrowed endpoint need not be reachable for the client to see its actual address.
const address = Object.assign(
  /** @param {Readonly<Record<string, string>>} values */
  async (values) => new URL(values.url).hostname,
  { endpoint: { protocol: 'http' } },
);
const service = tinfra.bind('app', container({ image: 'unused', endpoints: { url } }), {
  clients: { web: address },
});
const outputs = { url: 'http://staging.example.test' };
const replacement = external(outputs, { endpoints: { url: { protocol: 'http' } } });
await service.with({ app: replacement }).run({ needs: ['app'] }, ({ app }) => {
  assert.equal(app.clients.web, 'staging.example.test');
  assert.equal('client' in app, false);
});
await assert.rejects(async () => {
  const unknown = service.with({ app: external(outputs) });
  await unknown.run({ needs: ['app'] }, ({ app }) => app.clients.web);
}, /endpoint|protocol/i);
