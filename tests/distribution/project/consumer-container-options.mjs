import assert from 'node:assert/strict';
import { container } from 'tinfra/resources';

// The options no engine should receive are refused.
assert.throws(() => container({ image: 'x', network: 'host', port: 80, hostPort: 80 }), /hostPort/);
assert.throws(() => container({ image: 'x', binds: { '/a': 'b' } }), /absolute path/);
assert.throws(() => container({ image: 'x', capAdd: ['--privileged'] }), /capability name/);
