import { once } from 'node:events';
import { Agent } from 'node:http';
import { text } from 'node:stream/consumers';
import { expect, it } from 'vitest';
import { call, through, until, upstream } from './peers';

/** A caller that keeps its connection: one that closes it after the reply cannot go on uploading. */
const put = () => ({
  method: 'PUT',
  headers: { 'content-length': 6 },
  agent: new Agent({ keepAlive: true }),
});

it('goes on giving a function the upload it is reading after it replied', async () => {
  let read: Promise<string> | undefined;
  const { url } = await through((request) => {
    read = request.text();
    return new Response('ok');
  });
  const { sent, replied } = call(url, put());
  sent.write('abc');
  expect(await text(await replied)).toBe('ok');

  sent.end('def');

  await expect(read).resolves.toBe('abcdef');
});

it('lets a function that reads after replying know that the caller left', async () => {
  let read: Promise<string> | undefined;
  let signal: AbortSignal | undefined;
  const { url } = await through((request) => {
    signal = request.signal;
    read = request.text();
    read.catch(() => { });
    return new Response('ok');
  });
  const { sent, replied } = call(url, put());
  sent.write('abc');
  await text(await replied);

  expect(signal?.aborted).toBe(false);
  sent.destroy();

  await expect(read).rejects.toThrow('abandoned');
  expect(signal?.aborted).toBe(true);
});

it.each(['GET', 'HEAD'])('gives a function an empty chunked %s', async (method) => {
  const { url } = await through(
    (request) => new Response(null, { status: request.body ? 500 : 200 }),
  );
  const { sent, replied } = call(url, { method, headers: { 'transfer-encoding': 'chunked' } });
  sent.end();

  expect((await replied).statusCode).toBe(200);
});

it('gives the whole upload to a service that replies early and goes on reading', async () => {
  let read: Promise<string> | undefined;
  const bank = await upstream((request, response) => {
    read = text(request);
    response.writeHead(202).end('early');
  });
  const { url } = await through(bank.url);
  const { sent, replied } = call(url, put());
  sent.write('abc');
  const reply = await replied;
  expect(await text(reply)).toBe('early');

  sent.end('def');
  await once(sent, 'close');

  await expect(read).resolves.toBe('abcdef');
  await until(async () => (await bank.connections()) === 0);
});
