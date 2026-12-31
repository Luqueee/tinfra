import { Result } from 'effect';
import { describe, expect, it } from 'vitest';
import { validate } from '../../../../src/project/setup/check';
import { plan, ref, secret } from '../../../../src/project/setup/manifest';
import type { Manifest } from '../../../../src/project/setup/manifest';
import { localUrl } from '../../../../src/runtime/resources/providers/readiness/condition';

const health = { type: 'http', path: '/health' } as const;
const codes = (manifest: Manifest) => validate(manifest).map((problem) => problem.code);
/** `validate` over data no type has checked, such as a manifest written in JavaScript. */
const unchecked = (...bindings: object[]): unknown =>
  Reflect.apply(validate, undefined, [{ version: 2, bindings }]);
const tcp = (port: number) => ({ protocol: 'tcp', port });
const listening = { url: tcp(5000) };
const listeningOn = (listen: object) =>
  unchecked({ kind: 'service', name: 'web', command: ['x'], ready: health, listen });
const codesOfBox = (spec: object) => codes(plan().container('c', { image: 'x', ...spec }));
const pinned = (port: number, hostPort: number) => ({ protocol: 'tcp', port, hostPort });

const valid = plan()
  .database('db', { engine: 'postgres', database: 'shop' })
  .container('mongo', {
    image: 'mongo:7',
    endpoints: { url: { protocol: 'mongodb', port: 27017 } },
    expose: { url: 'mongodb://{address}' },
  })
  .service('api', {
    cwd: 'services/api',
    command: ['./api'],
    listen: { env: 'PORT' },
    env: {
      DB: ref('db', 'url'),
      MONGO: ref('mongo', 'url'),
      TOKEN: secret('API_TOKEN'),
    },
    ready: health,
  });

describe('validate', () => {
  it('accepts a sound manifest', () => {
    expect(validate(valid)).toEqual([]);
  });

  it('rejects a listen that clashes with another way of giving the port', () => {
    const base = { command: ['server'], ready: health, listen: { env: 'PORT', port: 4173 } };
    const web = (spec: Partial<typeof base> & { env?: Record<string, string> }) =>
      codes(plan().service('web', { ...base, ...spec }));
    expect(web({ command: ['server', '{port}'] })).toEqual(['listen-placeholder']);
    expect(web({ env: { PORT: '{port}' } })).toEqual(['listen-conflict']);
    expect(web({ env: { PORT: '4173' } })).toEqual([]);
    expect(codes(plan().service('web', { ...base, ready: { type: 'started' } }))).toEqual([
      'listen-ready',
    ]);
    const referred = plan()
      .service('a', { command: ['x'], ready: health })
      .service('web', { ...base, env: { PORT: ref('a', 'url') } });
    expect(codes(referred)).toEqual(['listen-conflict']);
  });

  it('rejects a listen that names nothing or a bad port', () => {
    for (const [listen, code] of [
      [{}, 'bad-listen'],
      [{ port: 70_000 }, 'bad-port'],
      [{ env: 'A-B' }, 'bad-env-name'],
      [{ env: 'PORT', host: 'x' }, 'unknown-field'],
    ] as const)
      expect(listeningOn(listen)).toEqual([expect.objectContaining({ code })]);
  });

  it('gives every problem a code, what is wrong and what to change', () => {
    const problems = validate(plan().service('Bad Name', { command: [], ready: health }));
    expect(problems.length).toBeGreaterThan(1);
    for (const problem of problems) {
      expect(problem.code).not.toBe('');
      expect(problem.message).not.toBe('');
      expect(problem.hint).not.toBe('');
    }
  });

  it('rejects an empty manifest', () => {
    expect(codes(plan())).toEqual(['empty-manifest']);
  });

  it('rejects unsafe and repeated names', () => {
    const base = { command: ['x'], ready: health } as const;
    for (const name of ['__proto__', 'constructor', 'prototype', 'Api', '1api', 'a_b', ''])
      expect(codes(plan().service(name, base)), name).toContain('bad-name');
    expect(codes(plan().service('api', base).service('api', base))).toEqual(['duplicate-name']);
  });

  it('rejects references to bindings and outputs that do not exist', () => {
    const base = { command: ['x'], ready: health } as const;
    const missing = plan().service('api', { ...base, env: { A: ref('db', 'url') } });
    expect(validate(missing).map((p) => p.message)).toEqual([
      'api: refers to "db", which is not declared',
    ]);
    const output = plan()
      .database('db', { engine: 'redis' })
      .service('api', { ...base, env: { A: ref('db', 'password') } });
    expect(validate(output)[0]?.hint).toBe('Its outputs are host, port, address, url');
  });

  it('rejects a cycle and names the bindings in it', () => {
    const manifest = plan()
      .container('a', { image: 'x', endpoints: listening, env: { B: ref('b', 'url') } })
      .container('b', { image: 'x', endpoints: listening, env: { A: ref('a', 'url') } });
    expect(validate(manifest).map((p) => p.message)).toEqual([
      'Bindings depend on each other: a -> b -> a',
    ]);
    const self = { image: 'x', endpoints: listening, env: { A: ref('a', 'url') } };
    expect(codes(plan().container('a', self))).toEqual(['cycle']);
  });

  it('accepts a service whose database is isolated per test', () => {
    const manifest = plan()
      .database('db', { engine: 'postgres', isolate: 'test' })
      .service('api', { command: ['x'], env: { D: ref('db', 'url') }, ready: health });
    expect(validate(manifest)).toEqual([]);
  });
});

describe('validate binding fields', () => {
  it('rejects a database engine Tinfra has no resource for and suggests a container', () => {
    const [problem] = validate(plan().database('docs', { engine: 'mongo' }));
    expect(problem?.code).toBe('unsupported-engine');
    expect(problem?.hint).toContain('.container("docs", { image: "mongo:<version>"');
    expect(codes(plan().database('cache', { engine: 'redis', isolate: 'test' }))).toEqual([
      'engine-option',
    ]);
  });

  it('rejects absolute paths and paths that leave the project, with either separator', () => {
    const base = { command: ['x'], ready: health } as const;
    for (const cwd of ['/srv/app', 'C:\\app', 'c:/app'])
      expect(codes(plan().service('a', { ...base, cwd })), cwd).toEqual(['absolute-path']);
    for (const cwd of ['../other', 'a/../../b', '..\\other'])
      expect(codes(plan().service('a', { ...base, cwd })), cwd).toEqual(['path-escape']);
    const build = { context: '.', dockerfile: '../Dockerfile' };
    expect(codes(plan().container('c', { build, endpoints: listening }))).toEqual(['path-escape']);
    expect(codes(plan().service('a', { ...base, cwd: 'services\\api' }))).toEqual([]);
  });

  it('rejects malformed fields', () => {
    const box = (spec: object) =>
      plan().container('c', { image: 'x', endpoints: listening, ...spec });
    const cases: [string, Manifest][] = [
      ['image-or-build', plan().container('c', { endpoints: listening })],
      ['image-or-build', box({ build: { context: '.' } })],
      ['bad-port', box({ endpoints: { url: tcp(70_000) } })],
      ['bad-env-name', box({ env: { 'A-B': 'x' } })],
      ['bad-secret-name', box({ env: { A: secret('token') } })],
      [
        'bad-ready',
        plan().service('a', { command: ['x'], ready: { type: 'http', path: 'health' } }),
      ],
      ['bad-ready', plan().service('a', { command: ['x'], ready: { type: 'tcp', timeoutMs: -1 } })],
      ['bad-ready', plan().service('a', { command: ['x'], ready: { ...health, endpoint: 'url' } })],
      ['empty-command', plan().service('a', { command: [], ready: health })],
      ['bad-expose', box({ expose: { client: '{host}' } })],
      ['bad-expose', box({ expose: { url: 'http://{hostname}' } })],
    ];
    for (const [code, manifest] of cases) expect(codes(manifest)).toContain(code);
  });
});

const serviceReady = (ready: object) =>
  unchecked({ kind: 'service', name: 'a', command: ['x'], ready });
const containerReady = (ready: object) =>
  unchecked({ kind: 'container', name: 'c', image: 'x', ready });

/** Whether the runtime would request this readiness path. */
const requested = (path: string) => Result.isSuccess(Result.try(() => localUrl(path)));

describe('validate readiness groups', () => {
  const exec = { type: 'exec', command: ['ok'] };
  const refused = [expect.objectContaining({ code: 'bad-ready' })];

  it('accepts nested groups of what each kind of binding can check', () => {
    const nested = { any: [{ all: [health, { type: 'tcp' }] }, { type: 'started' }] };
    expect(serviceReady({ ...nested, timeoutMs: 1000 })).toEqual([]);
    expect(containerReady({ all: [{ type: 'imageHealth' }, { any: [exec] }] })).toEqual([]);
  });

  it.each([
    ['/', true],
    ['/health?deep=1#x', true],
    ['/a%5Cb', true],
    ['/a b/../é', true],
    ['', false],
    ['health', false],
    ['//other', false],
    ['http://other/', false],
    ['/\\other', false],
    ['/a\\b', false],
    ['/a\\', false],
    ['/a/\\\\other', false],
    ['/a\tb', false],
    ['/\u0000', false],
  ])('judges the readiness path %j as the runtime does', (path, accepted) => {
    expect(requested(path)).toBe(accepted);
    expect(serviceReady({ type: 'http', path })).toEqual(accepted ? [] : refused);
  });

  it.each([
    ['an empty group', { all: [] }],
    ['both all and any', { all: [health], any: [health] }],
    ['a group with a type', { type: 'tcp', all: [health] }],
    ['a condition JSON cannot say', { any: [health, { type: 'probe' }] }],
    ['a command check of a service', { any: [health, exec] }],
    ['an image health of a service', { all: [{ type: 'imageHealth' }] }],
    ['a bad time deep inside', { all: [{ any: [health], timeoutMs: -1 }] }],
    ['a path that leaves the host', { any: [{ type: 'http', path: '//elsewhere' }, health] }],
    ['a status that is no number', { ...health, status: 'ok' }],
  ])('refuses %s', (_, ready) => {
    expect(serviceReady(ready)).toMatchObject(refused);
  });

  it.each([
    ['a backslash that names a host', { ...health, path: '/\\elsewhere' }],
    ['a tab that hides one', { ...health, path: '/\t/elsewhere' }],
    ['a line break in the path', { ...health, path: '/health\n' }],
    ['a full URL', { ...health, path: 'http://elsewhere/' }],
    ['a status under 100', { ...health, status: 99 }],
    ['a status over 599', { ...health, status: 999 }],
    ['a time no timer can hold', { type: 'tcp', timeoutMs: 2_147_483_648 }],
    ['such a time to settle', { any: [health, { type: 'started', settleMs: 2_147_483_648 }] }],
  ])('refuses %s', (_, ready) => {
    expect(serviceReady(ready)).toMatchObject(refused);
  });

  it('accepts the limits of a status and of a time, and a query', () => {
    const path = '/health?token=x';
    const timeoutMs = 2_147_483_647;
    expect(serviceReady({ type: 'http', path, status: 100, timeoutMs })).toEqual([]);
    expect(serviceReady({ ...health, status: 599 })).toEqual([]);
  });

  it.each([
    ['a blank program', ['  ']],
    ['no program', []],
    ['a NUL in the program', ['o\0k']],
    ['a NUL in an argument', ['ok', 'a\0b']],
  ])('refuses a command with %s, in any branch', (_, command) => {
    expect(containerReady({ any: [exec, { type: 'exec', command }] })).toMatchObject(refused);
  });

  it('does not repeat what it was given, which may hold a secret', () => {
    const given = [
      serviceReady({ type: 'http', path: '//elsewhere/?token=s3cret' }),
      serviceReady({ type: 's3cret' }),
      serviceReady({ type: 'tcp', endpoint: 's3cret' }),
      containerReady({ type: 'exec', command: ['s3cret\0'] }),
      unchecked({
        kind: 'container',
        name: 'c',
        image: 'x',
        endpoints: { api: tcp(80) },
        ready: { type: 'tcp', endpoint: 's3cret' },
      }),
    ];
    expect(JSON.stringify(given)).not.toContain('s3cret');
  });

  it('checks the endpoint of every condition of a container', () => {
    // Without endpoints a TCP check has nowhere to go, also when another condition would do.
    expect(containerReady({ any: [exec, { type: 'tcp' }] })).toMatchObject(refused);
    expect(containerReady({ any: [exec, { type: 'started' }] })).toMatchObject(refused);
  });
});

describe('validate container endpoints', () => {
  const two = { api: { protocol: 'http', port: 80 }, admin: tcp(81) };

  it('needs an endpoint for the default check, and takes an exec check without one', () => {
    expect(codesOfBox({})).toEqual(['bad-ready']);
    expect(codesOfBox({ ready: { type: 'exec', command: ['ok'] } })).toEqual([]);
  });

  it('asks which endpoint to check when several ports can answer', () => {
    expect(codesOfBox({ endpoints: two })).toEqual(['bad-ready']);
    expect(codesOfBox({ endpoints: two, ready: { type: 'tcp', endpoint: 'admin' } })).toEqual([]);
    expect(codesOfBox({ endpoints: two, ready: { type: 'http', path: '/' } })).toEqual([]);
    const onTcp = { type: 'http', path: '/', endpoint: 'admin' };
    expect(codesOfBox({ endpoints: two, ready: onTcp })).toEqual(['bad-ready']);
  });

  it('builds an output from one port only', () => {
    const checked = { endpoints: two, ready: { type: 'tcp', endpoint: 'api' } };
    expect(codesOfBox({ ...checked, expose: { admin: 'tcp://{address}' } })).toEqual([]);
    expect(codesOfBox({ ...checked, expose: { dsn: '{address}' } })).toEqual(['bad-expose']);
  });

  it('rejects host ports no engine can publish', () => {
    for (const endpoints of [
      { a: pinned(80, 9000), b: pinned(81, 9000) },
      { a: pinned(80, 9000), b: pinned(80, 9001) },
    ])
      expect(codesOfBox({ endpoints, ready: { type: 'tcp', endpoint: 'a' } })).toContain(
        'bad-endpoint',
      );
  });

  it('gives only the declared outputs to a ref, with no implicit host or port', () => {
    const manifest = plan()
      .container('c', { image: 'x', endpoints: { api: tcp(80) }, expose: { dsn: '{address}' } })
      .service('s', { command: ['x'], env: { A: ref('c', 'host') }, ready: health });
    expect(validate(manifest).map((problem) => problem.hint)).toEqual(['Its outputs are api, dsn']);
  });
});

describe('validate a manifest written for another format', () => {
  it('says how to migrate version 1 and reads nothing else in it', () => {
    const problems: unknown = Reflect.apply(validate, undefined, [
      { version: 1, bindings: [{ kind: 'service', name: 'Bad', env: { TOKEN: 'sensitive' } }] },
    ]);
    const hint: unknown = expect.stringMatching(/listen.*endpoints.*container: \{ image \}/);
    expect(problems).toEqual([
      expect.objectContaining({
        code: 'unsupported-version',
        message: 'Manifest version 1 is not supported',
        hint,
      }),
    ]);
    expect(JSON.stringify(problems)).not.toContain('sensitive');
  });

  it('refuses the retired keys instead of ignoring them', () => {
    const ready = { type: 'exec', command: ['ok'] };
    for (const binding of [
      { kind: 'service', name: 'a', command: ['x'], ready: health, port: 80 },
      { kind: 'container', name: 'a', image: 'x', ready, port: 80 },
      { kind: 'database', name: 'a', engine: 'redis', image: 'redis:6' },
    ])
      expect(unchecked(binding)).toEqual([expect.objectContaining({ code: 'unknown-field' })]);
  });

  it('refuses an image it would not use, rather than running the default one', () => {
    for (const container of ['redis:6', { image: '' }, { image: 6 }])
      expect(unchecked({ kind: 'database', name: 'a', engine: 'redis', container })).toEqual([
        expect.objectContaining({ code: 'bad-image' }),
      ]);
  });
});
