import { connect } from 'node:net';
import { describe, expect, it } from 'vitest';
import { resilience } from '../../../../src/protocols/checks';
import { open } from '../../../../src/runtime/environment';
import { httpFaults, network } from '../../../../src/protocols/network';
import { sleep, upstream } from '../proxy/peers';
import { bank } from './bank';

describe('what a fault does to a call', () => {
  it('loses the reply after the service did the work, only for the asked status', async () => {
    const { faults, charges, post } = await bank();
    const lost = faults.loseReply({ method: 'POST', status: 201 }).once();
    const seen = await lost.during(async () => [
      await post('a', '/bad'),
      ...(await Promise.all([post('b'), post('c')]))
        .map(String)
        .toSorted((a, b) => a.localeCompare(b)),
      await post('d'),
    ]);
    expect(seen).toEqual([400, '201', 'lost', 201]);
    expect(charges.map(({ key }) => key).toSorted()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps breaking when asked to always, and stops with the action', async () => {
    const { faults, post } = await bank();
    const lost = faults.loseReply({ path: '/charges' }).always();
    await expect(lost.during(() => Promise.all([post('a'), post('b')]))).resolves.toEqual([
      'lost',
      'lost',
    ]);
    await expect(post('c')).resolves.toBe(201);
  });

  it('fails a call before it reaches the service', async () => {
    const { faults, charges, post } = await bank();
    await expect(
      faults
        .unreachable({})
        .once()
        .during(() => post('a')),
    ).resolves.toBe('lost');
    const other = await bank();
    const answering = other.faults.respond({ status: 503 }).once();
    const large = () => other.post('b', '/charges', 'x'.repeat(5e6));
    await expect(answering.during(large)).resolves.toBe(503);
    expect([...charges, ...other.charges]).toEqual([]);
  });

  it('delays a call that still arrives', async () => {
    const { faults, charges, post } = await bank();
    const began = performance.now();
    const slow = faults.latency({ delayMs: 150 }).once();
    await expect(slow.during(() => post('a'))).resolves.toBe(201);
    expect(performance.now() - began).toBeGreaterThan(140);
    expect(charges).toHaveLength(1);
  });

  it('breaks a function that plays a service in the same way', async () => {
    let asked = 0;
    await using net = await open(
      network({ services: { mail: () => new Response(`sent ${(asked += 1)}`) } }),
    );
    const lost = httpFaults(net).loseReply({}).once();
    const send = () => fetch(net.url.mail, { method: 'POST', body: 'hello' });
    await expect(lost.during(send)).rejects.toThrow();
    expect(asked).toBe(1);
  });

  it('keeps the failure of the action and restores the route', async () => {
    const { faults, post } = await bank();
    const failure = new Error('the action broke');
    const lost = faults.loseReply({}).once();
    await expect(
      lost.during(() => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    await expect(post('a')).resolves.toBe(201);
    await expect(lost.during(() => post('b'))).rejects.toThrow('used before');
  });
});

const service = () => new Response();

describe('what a fault cannot claim', () => {
  it('names the unused route when no call arrived, also after a bare TCP connection', async () => {
    const { faults, url } = await bank();
    const opened = async () => {
      const socket = connect(Number(new URL(url).port), '127.0.0.1');
      await new Promise((resolve) => socket.once('connect', resolve));
      socket.end();
      await sleep(20);
    };
    await expect(faults.unreachable({}).once().during(opened)).rejects.toThrow(
      `Is the application using bank (${url})?`,
    );
  });

  it('owns the network alone', async () => {
    const { faults, post } = await bank();
    const other = faults.unreachable({}).once();
    await faults
      .latency({ delayMs: 10 })
      .once()
      .during(async () => {
        await expect(other.during(() => post('b'))).rejects.toMatchObject({
          code: 'network_busy',
        });
        const check = resilience({ faults: other, run: () => 1, verify: () => true });
        await expect(check).rejects.toMatchObject({ code: 'network_busy' });
        await post('a');
      });
  });

  it('reports a protocol that the network refused while it was armed', async () => {
    const { faults, post, url } = await bank();
    const upgrade = async () => {
      await post('a');
      const socket = connect(Number(new URL(url).port), '127.0.0.1');
      socket.write(
        'GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
      );
      socket.resume();
      await new Promise((resolve) => socket.once('close', resolve));
    };
    await expect(faults.unreachable({}).once().during(upgrade)).rejects.toThrow('bank websocket');
  });

  it(
    'does not count a lost reply that the service never finishes',
    { timeout: 15_000 },
    async () => {
      const { url: address } = await upstream((_, response) => {
        response.writeHead(200).write('data: 1\n\n');
      });
      await using net = await open(network({ services: { events: address } }));
      const lost = httpFaults(net).loseReply({}).once();
      const read = () => fetch(net.url.events).then((response) => response.text());
      await expect(lost.during(() => read().catch(() => 'cut'))).rejects.toThrow('unconfirmed');
    },
  );

  it('lets go of what it holds when the network closes', async () => {
    const { net, faults, charges, post } = await bank();
    const slow = faults.latency({ delayMs: 60_000 }).once();
    const run = async () => {
      const sent = post('a');
      await sleep(50);
      await net.close();
      return sent;
    };
    await expect(slow.during(run)).rejects.toThrow('the network closed');
    expect(charges).toEqual([]);
  });

  it('asks for the service when there are several, and for one way to select', async () => {
    await using net = await open(network({ services: { a: service, b: service } }));
    const faults = httpFaults(net);
    expect(() => faults.unreachable({})).toThrow('name one of a, b');
    const operation = { method: 'POST', path: '/x' };
    // @ts-expect-error -- either the operation or a method and a path
    expect(() => faults.unreachable({ service: 'a', operation, path: '/x' })).toThrow('not both');
    expect(() => faults.latency({ service: 'a', delayMs: 0 })).toThrow('delayMs');
    await net.close();
    await expect(
      faults
        .unreachable({ service: 'a' })
        .once()
        .during(() => 1),
    ).rejects.toThrow('closed');
  });
});
