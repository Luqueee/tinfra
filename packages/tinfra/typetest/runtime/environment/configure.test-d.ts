import { expectTypeOf } from 'vitest';
import { external } from '../../../src/infrastructure';
import { tinfra } from '../../../src/runtime/environment';

const project = tinfra.bind('db', external({ url: 'postgres://db' }));

// Configuring keeps what the project has, and `tinfra` stays an object.
expectTypeOf(project.configure({ cleanupTimeoutMs: 90_000 })).toEqualTypeOf(project);
expectTypeOf(tinfra.configure({})).toEqualTypeOf(tinfra);
expectTypeOf(tinfra).not.toBeFunction();

// @ts-expect-error -- milliseconds are a number
tinfra.configure({ cleanupTimeoutMs: '90s' });
// @ts-expect-error -- not a setting
tinfra.configure({ limits: {} });
// @ts-expect-error -- the settings are required
tinfra.configure();

// The bound of a start, which had another name.
tinfra.bind('cache', external({ url: 'redis://cache' }), { startupTimeoutMs: 60_000 });
// @ts-expect-error -- now `startupTimeoutMs`
tinfra.bind('cache', external({ url: 'redis://cache' }), { timeoutMs: 60_000 });
