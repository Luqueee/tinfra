import { expect, it } from 'vitest';
import { drizzleClient } from '../../../../src/infrastructure/drivers/postgres';

it('requires a URL without exposing outputs', async () => {
  const factory = drizzleClient({});
  await expect(factory({}, { signal: new AbortController().signal })).rejects.toThrow(
    'A Drizzle client needs a url',
  );
});

it('honors cancellation before creating a client', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    drizzleClient({})({ url: 'postgres://localhost/db' }, { signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
});
