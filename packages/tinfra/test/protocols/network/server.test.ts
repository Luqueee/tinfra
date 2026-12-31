import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, RequestListener } from 'node:http';
import { text } from 'node:stream/consumers';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it } from 'vitest';
import { open, tinfra } from '../../../src/runtime/environment';
import { network } from '../../../src/protocols/network';
import { ref, template } from '../../../src/runtime/resources';
import { external } from '../../../src/runtime/resources/providers';

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

async function listen(listener: RequestListener, port = 0) {
  const server = createServer(listener);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (typeof address !== 'object' || !address) throw new Error('No port');
  const close = () =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  cleanup.push(close);
  return { port: address.port, url: `http://127.0.0.1:${address.port}`, close };
}

/** Rejects when somebody still listens there. */
const isFree = async (url: string) => {
  const { close } = await listen(() => {}, Number(new URL(url).port));
  await close();
};

it('forwards method, path, query, headers and body, and the whole response', async () => {
  const seen: { line?: string; headers?: IncomingHttpHeaders; body?: string } = {};
  const zipped = gzipSync('hello');
  const bank = await listen(async (request, response) => {
    seen.line = `${request.method} ${request.url}`;
    seen.headers = request.headers;
    seen.body = await text(request);
    response.writeHead(207, {
      'content-encoding': 'gzip',
      'set-cookie': ['a=1', 'b=2'],
      'x-bank': 'yes',
    });
    response.end(zipped);
  });
  await using net = await open(network({ services: { bank: `${bank.url}/v1` } }));

  const response = await fetch(`${net.url.bank}/charges?x=1&x=2`, {
    method: 'PATCH',
    headers: { 'x-shop': 'one', 'content-type': 'text/plain' },
    body: 'ñ',
  });

  expect(seen).toMatchObject({ line: 'PATCH /v1/charges?x=1&x=2', body: 'ñ' });
  expect(seen.headers).toMatchObject({
    'x-shop': 'one',
    'content-type': 'text/plain',
    'content-length': '2',
    host: new URL(bank.url).host,
  });
  expect(response.status).toBe(207);
  expect(response.headers.get('x-bank')).toBe('yes');
  expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
  expect(await response.text()).toBe('hello');
});

it('lets a function play a service', async () => {
  await using net = await open(
    network({
      services: {
        bank: async (request) =>
          new Response(`${request.method} ${new URL(request.url).search} ${await request.text()}`, {
            status: 202,
            headers: { 'x-key': request.headers.get('x-key') ?? '' },
          }),
      },
    }),
  );
  const response = await fetch(`${net.url.bank}/a?b=1`, {
    method: 'POST',
    headers: { 'x-key': 'k' },
    body: 'hi',
  });
  expect([response.status, response.headers.get('x-key'), await response.text()]).toEqual([
    202,
    'k',
    'POST ?b=1 hi',
  ]);
  const empty = await fetch(net.url.bank, { method: 'HEAD' });
  expect([empty.status, await empty.text()]).toEqual([202, '']);
});

it('tells a function the address that was called, to build links', async () => {
  await using net = await open(network({ services: { blog: ({ url }) => new Response(url) } }));
  const response = await fetch(`${net.url.blog}/feed.xml?page=2`);
  expect(await response.text()).toBe(`${net.url.blog}/feed.xml?page=2`);
});

it('closes the connection when the service is down, and stays usable', async () => {
  const bank = await listen((_, response) => response.end('ok'));
  await using net = await open(
    network({ services: { bank: bank.url, mail: () => new Response('hi') } }),
  );
  await bank.close();
  await expect(fetch(net.url.bank)).rejects.toThrow();
  expect(await (await fetch(net.url.mail)).text()).toBe('hi');
});

it('listens on the port and the host it is given', async () => {
  const taken = await listen(() => {});
  await taken.close();
  await using net = await open(
    network({
      services: { bank: () => new Response('hi') },
      ports: { bank: taken.port },
      host: '0.0.0.0',
    }),
  );
  expect(net.url.bank).toBe(taken.url);
  expect(await (await fetch(net.url.bank)).text()).toBe('hi');
});

it.each([
  ['a remote address', 'https://api.bank.example', 'is not on this machine'],
  ['credentials', 'http://user:hunter2@localhost:1', 'password in its address'],
  ['another protocol', 'postgres://localhost:1', 'is not an http: or https: address'],
  ['no URL', 'user:hunter2@bank', 'http'],
  ['a missing port', 'localhost', 'is not a URL'],
])('refuses %s without repeating it', async (_, bank, message) => {
  const error: unknown = await open(network({ services: { bank } })).catch(
    (caught: unknown) => caught,
  );
  expect(error).toMatchObject({ code: 'invalid_network' });
  expect(String(error)).toContain('Service "bank"');
  expect(String(error)).toContain(message);
  expect(String(error)).not.toContain('hunter2');
});

it('refuses a port for a service that does not exist', async () => {
  const ports: Record<string, number> = { bnak: 1 };
  await expect(
    open(network({ services: { bank: () => new Response() }, ports })),
  ).rejects.toMatchObject({
    code: 'invalid_network',
    message: '"ports" names "bnak", which is not in "services"',
  });
});

it('leaves nothing open when one port is taken', async () => {
  const [first, taken] = [await listen(() => {}), await listen(() => {})];
  await first.close();
  const opening = open(
    network({
      services: { bank: () => new Response(), mail: () => new Response() },
      ports: { bank: first.port, mail: taken.port },
    }),
  );
  await expect(opening).rejects.toMatchObject({ code: 'invalid_network' });
  await expect(opening).rejects.toThrow('Service "mail" cannot listen on');
  await isFree(first.url);
});

it('frees its ports, with a call in progress, when a test fails', async () => {
  let url = '';
  let pending: Promise<unknown> | undefined;
  const test = async () => {
    const events = new EventEmitter();
    const arrival = once(events, 'call');
    const bank = () => {
      events.emit('call');
      return new Promise<Response>(() => {});
    };
    await using net = await open(network({ services: { bank } }));
    url = net.url.bank;
    pending = fetch(url).catch(() => 'cut');
    await arrival;
    throw new Error('The test failed');
  };
  await expect(test()).rejects.toThrow('The test failed');
  expect(await pending).toBe('cut');
  await isFree(url);
});

it('closes twice', async () => {
  const net = await open(network({ services: { bank: () => new Response() } }));
  await Promise.all([net.close(), net.close()]);
  await net.close();
  await isFree(net.url.bank);
});

it('listens only once started, each start on addresses of its own', async () => {
  const reserved = await listen(() => {});
  await reserved.close();
  const fixed = network({
    services: { bank: () => new Response('fixed') },
    ports: { bank: reserved.port },
  });
  await isFree(reserved.url);
  const free = network({ services: { bank: () => new Response('free') } });
  await using one = await open(free);
  await using two = await open(free);
  expect(one.url.bank).not.toBe(two.url.bank);
  await one.close();
  expect(await (await fetch(two.url.bank)).text()).toBe('free');
  await using net = await open(fixed);
  expect(net.url.bank).toBe(reserved.url);
});

it('leaves its port free when it is cancelled while it starts', async () => {
  const reserved = await listen(() => {});
  await reserved.close();
  const controller = new AbortController();
  const declared = network({
    services: { bank: () => new Response() },
    ports: { bank: reserved.port },
  });
  const opening = open(declared, { signal: controller.signal });
  controller.abort(new Error('No longer needed'));
  await expect(opening).rejects.toThrow('No longer needed');
  await isFree(reserved.url);
});

const answer = (body: string) => () => new Response(body);
/** What a script could put in place of a method of its view. */
const ignore = async () => {};

it('serves services named like members of the view or of every object', async () => {
  await using net = await open(
    network({
      services: {
        url: answer('url'),
        close: answer('close'),
        constructor: answer('constructor'),
        ['__proto__']: answer('__proto__'),
      },
    }),
  );
  const answers = Object.entries<string>(net.url).map(async ([name, url]) => [
    name,
    await (await fetch(url)).text(),
  ]);
  expect(await Promise.all(answers)).toEqual(
    ['url', 'close', 'constructor', '__proto__'].map((name) => [name, name]),
  );
});

it('reads upstreams from references and templates, and gives others its addresses as text', async () => {
  const bank = await listen((request, response) => response.end(request.url));
  const upstream = external({ url: bank.url });
  const front = network({
    services: {
      bank: ref(upstream, 'url'),
      v1: template`${ref(upstream, 'url')}/v1`,
    },
  });
  const back = network({ services: { bank: ref(front, 'v1') } });
  const project = tinfra.bind('upstream', upstream).bind('front', front).bind('back', back);
  await project.run({ needs: ['back'] }, async (values, { get }) => {
    const direct = await get('front');
    expect(await (await fetch(`${values.back.url.bank}/a`)).text()).toBe('/v1/a');
    expect(await (await fetch(`${direct.url.bank}/b`)).text()).toBe('/b');
  });
});

it('refuses an upstream it reads from another resource without repeating it', async () => {
  const upstream = external({ url: 'http://user:hunter2@localhost:1' });
  const project = tinfra
    .bind('upstream', upstream)
    .bind('net', network({ services: { bank: ref(upstream, 'url') } }));
  const error: unknown = await project
    .run({ needs: ['net'] }, () => {})
    .catch((caught: unknown) => caught);
  expect(error).toMatchObject({ id: 'net', cause: { code: 'invalid_network' } });
  expect(String(error)).not.toContain('hunter2');
});

it('closes its own view alone, and is released whatever was done to that view', async () => {
  const project = tinfra
    .bind('closed', network({ services: { bank: () => new Response('closed') } }))
    .bind('kept', network({ services: { bank: () => new Response('kept') } }));
  let kept = '';
  await project.run({ needs: ['closed', 'kept'] }, async (values) => {
    await values.closed.close();
    await isFree(values.closed.url.bank);
    expect(await (await fetch(values.kept.url.bank)).text()).toBe('kept');
    kept = values.kept.url.bank;
    values.kept.close = ignore;
    values.kept[Symbol.asyncDispose] = ignore;
  });
  await isFree(kept);
});
