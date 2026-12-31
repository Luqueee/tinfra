import { expect, it } from 'vitest';
import { dragonfly } from '../../../../src/infrastructure/resources';
import { start } from './start';

it('runs like Redis, with its own server and client commands', async () => {
  const open = await start(dragonfly);
  expect(open.spec).toMatchObject({
    image: 'docker.dragonflydb.io/dragonflydb/dragonfly:v2.1.0',
    ports: [6379],
  });
  expect(open.exec).toEqual(['redis-cli', '-h', '127.0.0.1', '-p', '6379', 'ping']);
  const locked = await start(dragonfly, { password: 'pw' });
  expect(locked.spec?.command).toEqual(['dragonfly', '--requirepass', 'pw']);
  expect(locked.outputs?.url).toBe('redis://:pw@127.0.0.1:49300');
});
