import assert from 'node:assert/strict';
import { container } from 'tinfra/resources';

// The options no engine should receive are refused.
const url = { protocol: 'http', port: 80 };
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
