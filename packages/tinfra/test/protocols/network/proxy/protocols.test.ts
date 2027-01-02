import { once } from 'node:events';
import { connect as connectHttp2 } from 'node:http2';
import { text } from 'node:stream/consumers';
import { expect, it } from 'vitest';
import { call, through, until, upstream } from './peers';

it('asks the service whether to continue before the caller sends the body', async () => {
  const bank = await upstream(() => {});
  bank.server.on('checkContinue', (request, response) => {
    if (request.headers['x-refuse']) {
      response.writeHead(417).end('no');
    } else {
      response.writeContinue();
      void text(request).then((body) => response.end(body));
    }
  });
  const { url } = await through(bank.url);
  const expecting = { method: 'PUT', headers: { expect: '100-continue' } };

  const accepted = call(url, expecting);
  accepted.sent.flushHeaders();
  await once(accepted.sent, 'continue');
  accepted.sent.end('body');
  expect(await text(await accepted.replied)).toBe('body');

  let continued = false;
  const refused = call(url, { ...expecting, headers: { ...expecting.headers, 'x-refuse': '1' } });
  refused.sent.on('continue', () => (continued = true)).flushHeaders();
  expect((await refused.replied).statusCode).toBe(417);
  expect(continued).toBe(false);
});

it.each(['a service', 'a function'])('tells %s to continue', async (kind) => {
  const bank = await upstream((request, response) => {
    void text(request).then((body) => response.end(body));
  });
  const { url } = await through(
    kind === 'a function' ? async (request) => new Response(await request.text()) : bank.url,
  );

  const { sent, replied } = call(url, { method: 'PUT', headers: { expect: '100-continue' } });
  sent.flushHeaders();
  await once(sent, 'continue');
  sent.end('body');

  expect(await text(await replied)).toBe('body');
});

it('carries trailers both ways', async () => {
  const bank = await upstream((request, response) => {
    void text(request).then((body) => {
      response.writeHead(200, { trailer: 'x-sum' });
      response.write(`${body} ${request.trailers['x-sent']}`);
      response.addTrailers({ 'x-sum': '2' });
      response.end();
    });
  });
  const { url } = await through(bank.url);

  const { sent, replied } = call(url, { method: 'POST', headers: { trailer: 'x-sent' } });
  sent.write('body');
  sent.addTrailers({ 'x-sent': '1' });
  sent.end();
  const reply = await replied;

  expect(await text(reply)).toBe('body 1');
  expect(reply.trailers).toEqual({ 'x-sum': '2' });
});

it('calls only the declared service, whatever host the request line names', async () => {
  const strays: string[] = [];
  const other = await upstream((request, response) => {
    strays.push(request.url ?? '');
    response.end('other');
  });
  const bank = await upstream((_, response) => response.end('bank'));
  const { url } = await through(bank.url);

  const { sent, replied } = call(url, { path: `${other.url}/private` });
  sent.end();

  expect(await text(await replied)).toBe('bank');
  expect(strays).toEqual([]);
});

it('forwards to an https service', async () => {
  const bank = await upstream((request, response) => request.pipe(response), true);
  const { url } = await through(bank.url);
  const post = () => fetch(url, { method: 'POST', body: 'secret' });

  // The certificate of the test is signed by nobody: it is refused, like the caller would.
  await expect(post()).rejects.toThrow();

  const before = process.env['NODE_TLS_REJECT_UNAUTHORIZED'];
  process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
  try {
    expect(await (await post()).text()).toBe('secret');
  } finally {
    if (before === undefined) delete process.env['NODE_TLS_REJECT_UNAUTHORIZED'];
    else process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = before;
  }
});

it.each([
  ['websocket', 'websocket'],
  ['H2C', 'h2c'],
  ['secret-token', 'upgrade'],
])('refuses an upgrade to %s without calling the service', async (to, named) => {
  let calls = 0;
  const bank = await upstream((_, response) => {
    calls += 1;
    response.end();
  });
  const { url } = await through(bank.url);

  const { sent, replied } = call(url, { headers: { connection: 'Upgrade', upgrade: to } });
  sent.end();
  const reply = await replied;

  expect(reply.statusCode).toBe(501);
  expect(await text(reply)).toBe(`Service "bank": the network does not carry ${named}`);
  expect(calls).toBe(0);
});

it('closes an HTTP/2 connection, and goes on carrying HTTP/1.1', async () => {
  const bank = await upstream((_, response) => response.end('ok'));
  const { url } = await through(bank.url);

  const session = connectHttp2(url);
  let closed = false;
  session.on('error', () => {}).on('close', () => (closed = true));
  session.request().on('error', () => {});
  await until(() => closed);

  expect(await (await fetch(url)).text()).toBe('ok');
});
