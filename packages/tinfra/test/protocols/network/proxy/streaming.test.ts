import { once } from 'node:events';
import { connect } from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buffer, text } from 'node:stream/consumers';
import { expect, it } from 'vitest';
import { call, sleep, through, until, upstream } from './peers';

const SIZE = 64 << 20;
const chunk = Buffer.alloc(64 << 10, 'a');

/** Writes `SIZE` bytes as fast as `to` takes them, and counts what it has handed over. */
function pour(to: NodeJS.WritableStream) {
  const poured = { bytes: 0 };
  const more = () => {
    while (poured.bytes < SIZE) {
      poured.bytes += chunk.length;
      if (!to.write(chunk)) {
        to.once('drain', more);
        return;
      }
    }
    to.end();
  };
  more();
  return poured;
}

/** What the writer had handed over once it stopped moving: the closed gate holds it. */
async function held(poured: { readonly bytes: number }) {
  await until(async () => {
    const before = poured.bytes;
    await sleep(100);
    return before > 0 && poured.bytes === before;
  });
  return poured.bytes;
}

it('downloads only as fast as the caller reads', async () => {
  let poured = { bytes: 0 };
  const bank = await upstream((_, response) => {
    poured = pour(response);
  });
  const { url } = await through(bank.url);

  const { sent, replied } = call(url);
  sent.end();
  const reply = await replied;
  // The caller does not read yet: that is the closed gate.
  expect(await held(poured)).toBeLessThan(SIZE / 2);

  expect((await buffer(reply)).length).toBe(SIZE);
  expect(poured.bytes).toBe(SIZE);
});

it('uploads only as fast as the service reads', async () => {
  let arrived: [IncomingMessage, ServerResponse] | undefined;
  const bank = await upstream((...exchange) => {
    arrived = exchange;
  });
  const { url } = await through(bank.url);

  const { sent, replied } = call(url, { method: 'PUT' });
  const poured = pour(sent);
  await until(() => arrived !== undefined);
  // The service does not read yet: that is the closed gate.
  expect(await held(poured)).toBeLessThan(SIZE / 2);

  if (!arrived) throw new Error('The upload never arrived');
  const [request, response] = arrived;
  response.end(String((await buffer(request)).length));
  expect(await text(await replied)).toBe(String(SIZE));
  expect(poured.bytes).toBe(SIZE);
});

const events = (response: ServerResponse) => {
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  response.flushHeaders();
};

it('delivers server-sent events as they arrive, and tells the service that the caller left', async () => {
  const opened: ServerResponse[] = [];
  let closed = false;
  const bank = await upstream((_, response) => {
    events(response);
    opened.push(response);
    response.on('close', () => (closed = true));
  });
  const { url } = await through(bank.url);

  const { sent, replied } = call(url);
  sent.end();
  // The headers arrive before the first event.
  const reply = await replied;
  opened[0]?.write('data: 1\n\n');
  expect(String((await once(reply, 'data'))[0])).toBe('data: 1\n\n');
  expect(closed).toBe(false);

  sent.destroy();
  await until(async () => closed && (await bank.connections()) === 0);
});

it('cuts the caller when the service cuts its reply', async () => {
  const bank = await upstream((_, response) => {
    response.writeHead(200, { 'content-length': 100 });
    response.write('half', () => response.destroy());
  });
  const { url } = await through(bank.url);

  const response = await fetch(url);
  await expect(response.text()).rejects.toThrow();
});

it('lets the service know that the caller abandoned an upload', async () => {
  let lost: boolean | undefined;
  let started = false;
  const bank = await upstream((request) => {
    started = true;
    request.on('close', () => (lost = !request.complete)).resume();
  });
  const { url } = await through(bank.url);

  const { sent } = call(url, { method: 'POST', headers: { 'content-length': 100 } });
  sent.write('abc');
  await until(() => started);
  sent.destroy();

  await until(async () => lost === true && (await bank.connections()) === 0);
});

it('lets the service reply before the upload ends, and takes the rest of it', async () => {
  const bank = await upstream((_, response) => {
    response.writeHead(413).end('too big');
  });
  const { url } = await through(bank.url);
  // A bare socket: Node's client stops sending once it has the reply.
  const socket = connect(Number(new URL(url).port), '127.0.0.1');
  socket.write(`POST / HTTP/1.1\r\nHost: bank\r\nContent-Length: ${SIZE}\r\n\r\n`);
  socket.write(chunk);

  let received = '';
  socket.on('data', (data) => (received += data));
  await until(() => received.includes('too big'));
  expect(received).toMatch(/^HTTP\/1\.1 413 /);
  expect(received).not.toContain('Connection: close');

  for (let left = SIZE - chunk.length; left > 0; left -= chunk.length) {
    if (!socket.write(chunk)) await once(socket, 'drain');
  }
  // The connection goes on: the proxy read the whole upload.
  received = '';
  socket.write('GET / HTTP/1.1\r\nHost: bank\r\n\r\n');
  await until(() => received.includes('too big'));
  socket.destroy();
});

it('streams both ways through a function, as the bytes arrive', async () => {
  const { url } = await through(
    (request) => new Response(request.body, { headers: { 'x-echo': 'yes' } }),
  );

  const { sent, replied } = call(url, { method: 'POST' });
  sent.write('one');
  const reply = await replied;
  expect(String((await once(reply, 'data'))[0])).toBe('one');
  sent.end('two');

  expect(await text(reply)).toBe('two');
});

it('tells a function that the caller left, while it reads and while it replies', async () => {
  let aborted = 0;
  let cancelled = false;
  let upload: Promise<string> | undefined;
  const { url } = await through((request) => {
    request.signal.addEventListener('abort', () => (aborted += 1));
    if (request.method === 'POST') {
      upload = request.text();
      return upload.then((body) => new Response(body));
    }
    return new Response(new ReadableStream({ cancel: () => void (cancelled = true) }));
  });

  const posting = call(url, { method: 'POST', headers: { 'content-length': 100 } });
  posting.sent.write('abc');
  await until(() => upload !== undefined);
  posting.sent.destroy();
  await expect(upload).rejects.toThrow('abandoned');

  const listening = call(url);
  listening.sent.end();
  await listening.replied;
  listening.sent.destroy();
  await until(() => cancelled && aborted === 2);
});

it('leaves no connection and no listener behind when it closes in the middle of a call', async () => {
  const bank = await upstream((_, response) => events(response));
  const { net, url } = await through(bank.url);
  const { sent, replied } = call(url);
  sent.end();
  const reply = await replied;
  reply.on('error', () => {}).resume();

  await net.close();

  await until(async () => (await bank.connections()) === 0 && reply.destroyed);
  await expect(fetch(url)).rejects.toThrow();
});
