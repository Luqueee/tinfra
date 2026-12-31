import { expect, it } from 'vitest';
import { valkey } from '../../../../src/infrastructure/resources';
import { start } from './start';

it('runs like Redis, with its own server and client commands', async () => {
  const open = await start(valkey);
  expect(open.spec).toMatchObject({ image: 'valkey/valkey:8', ports: [6379] });
  expect(open.exec).toEqual(['valkey-cli', '-h', '127.0.0.1', '-p', '6379', 'ping']);
  const locked = await start(valkey, { password: 'pw' });
  expect(locked.spec?.command).toEqual(['valkey-server', '--requirepass', 'pw']);
  expect(locked.outputs?.url).toBe('redis://:pw@127.0.0.1:49300');
});
