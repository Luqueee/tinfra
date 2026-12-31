import { describe, expect, it, vi } from 'vitest';
import type { DockerClient } from '../../../../../src/infrastructure/engines/docker/api';
import { createRuntime } from '../../../../../src/infrastructure/engines/docker/api';
import { demux } from '../../../../../src/infrastructure/engines/docker/api/streams';

const spec = {
  image: 'image',
  env: { PASSWORD: 'secret-password' },
  ports: [80],
  labels: { app: 'test' },
  command: ['sleep', '60'],
};

function fake() {
  return {
    imageExists: vi.fn(async () => true),
    pull: vi.fn(async () => {}),
    create: vi.fn(async () => 'id'),
    start: vi.fn(async () => {}),
    ports: vi.fn(async () => ({ 80: 12345 })),
    exec: vi.fn(async () => ({ exitCode: 7, stdout: 'hello' })),
    logs: vi.fn(async () => 'logs'),
    inspect: vi.fn(async () => ({ running: true })),
    stop: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    build: vi.fn(async () => {}),
    list: vi.fn(async () => [{ id: 'id', value: 'v' }]),
    listByLabel: vi.fn(async () => ['id']),
  } satisfies DockerClient;
}

describe('API runtime', () => {
  it.each([true, false])('pulls only when image exists is %s', async (exists) => {
    const client = fake();
    vi.mocked(client.imageExists).mockResolvedValue(exists);
    const runtime = createRuntime(async () => client);
    const signal = new AbortController().signal;
    const result = await runtime.run(spec, { signal });
    expect(client.pull).toHaveBeenCalledTimes(exists ? 0 : 1);
    expect(client.create).toHaveBeenCalledWith(spec, expect.stringMatching(/^tinfra-/));
    expect(result.ports).toEqual({ 80: 12345 });
    expect(await result.exec(['true'], { signal })).toEqual({ exitCode: 7, stdout: 'hello' });
    expect(await result.logs()).toBe('logs');
    await result.remove({ signal });
    expect(await runtime.listByLabel({ key: 'app', value: 'test' })).toEqual(['id']);
  });

  it('always pulls and never rejects a missing image without pulling', async () => {
    const client = fake();
    const runtime = createRuntime(async () => client);
    const signal = new AbortController().signal;
    await runtime.run({ ...spec, pull: 'always' }, { signal });
    expect(client.pull).toHaveBeenCalledTimes(1);
    vi.mocked(client.imageExists).mockResolvedValue(false);
    await expect(runtime.run({ ...spec, pull: 'never' }, { signal })).rejects.toThrow(spec.image);
    expect(client.pull).toHaveBeenCalledTimes(1);
  });

  it('cleans up by id after abort during create', async () => {
    const client = fake();
    const controller = new AbortController();
    vi.mocked(client.create).mockImplementation(async () => {
      controller.abort(new Error('aborted'));
      return 'id';
    });
    await expect(
      createRuntime(async () => client).run(spec, { signal: controller.signal }),
    ).rejects.toThrow('aborted');
    expect(client.remove).toHaveBeenCalledWith('id');
    expect(client.start).not.toHaveBeenCalled();
  });

  it('waits for start to settle before cleaning up an abort', async () => {
    const client = fake();
    const controller = new AbortController();
    let finish: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      client.start.mockImplementation(
        () =>
          new Promise<void>((complete) => {
            finish = complete;
            resolve();
          }),
      );
    });
    const pending = createRuntime(async () => client).run(spec, { signal: controller.signal });
    await started;
    controller.abort(new Error('aborted'));
    expect(client.remove).not.toHaveBeenCalled();
    if (!finish) throw new Error('start did not begin');
    finish();
    await expect(pending).rejects.toThrow('aborted');
    expect(client.remove).toHaveBeenCalledWith('id');
  });

  it('cleans up by name after create failure without exposing environment', async () => {
    const client = fake();
    vi.mocked(client.create).mockRejectedValue(new Error('secret-password'));
    const result = createRuntime(async () => client).run(spec, {
      signal: new AbortController().signal,
    });
    await expect(result).rejects.toMatchObject({ message: 'Docker run failed for image image' });
    expect(client.remove).toHaveBeenCalledWith(expect.stringMatching(/^tinfra-/));
  });

  it('aborts pull without creating a container', async () => {
    const client = fake();
    const controller = new AbortController();
    vi.mocked(client.imageExists).mockResolvedValue(false);
    vi.mocked(client.pull).mockImplementation(async () => {
      controller.abort(new Error('aborted'));
      controller.signal.throwIfAborted();
    });
    await expect(
      createRuntime(async () => client).run(spec, { signal: controller.signal }),
    ).rejects.toThrow('aborted');
    expect(client.create).not.toHaveBeenCalled();
  });
});

function frame(type: number, text: string) {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

describe('Docker stream frames', () => {
  it('separates stdout and stderr in order', () => {
    expect(demux(Buffer.concat([frame(1, 'out'), frame(2, 'err'), frame(1, '!')]))).toEqual({
      stdout: 'out!',
      combined: 'outerr!',
    });
  });
});
