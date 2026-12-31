import { afterEach, expect, it, vi } from 'vitest';
import { postgresDriver } from '../../../../src/infrastructure/drivers/postgres';

const state = vi.hoisted(() => ({ connect: vi.fn(), query: vi.fn(), end: vi.fn() }));
vi.mock('pg', () => ({
  Client: class {
    connect = state.connect;
    query = state.query;
    end = state.end;
  },
}));
afterEach(() => vi.resetAllMocks());
const signal = () => new AbortController().signal;

it('runs parameterized statements and closes its connection once', async () => {
  state.connect.mockResolvedValue(undefined);
  state.end.mockResolvedValue(undefined);
  const connection = await postgresDriver.connect(
    { url: 'postgres://secret' },
    { signal: signal() },
  );
  state.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
  expect(await connection.select({ table: 't', where: { id: 1 }, orderBy: [], limit: 1 })).toEqual([
    { id: 1 },
  ]);
  expect(state.query).toHaveBeenLastCalledWith({
    text: 'SELECT * FROM "t" WHERE "id" = $1 LIMIT $2',
    values: [1, 1],
    queryMode: 'extended',
  });
  state.query.mockResolvedValueOnce({ rows: [{ count: 3 }] });
  expect(await connection.count({ table: 't', where: {} })).toBe(3);
  state.query.mockResolvedValueOnce({ rows: [] });
  await expect(connection.count({ table: 't', where: {} })).rejects.toThrow('Count failed');
  state.query.mockResolvedValueOnce({ rows: [{ id: 5, name: 'x' }] });
  expect(await connection.insert({ table: 't', values: { name: 'x' } })).toEqual({
    id: 5,
    name: 'x',
  });
  expect(state.query).toHaveBeenLastCalledWith({
    text: 'INSERT INTO "t" ("name") VALUES ($1) RETURNING *',
    values: ['x'],
    queryMode: 'extended',
  });
  await connection[Symbol.asyncDispose]();
  await connection[Symbol.asyncDispose]();
  expect(state.end).toHaveBeenCalledOnce();
});

it('fails to connect without leaking the URL, and closes what it opened', async () => {
  state.connect.mockRejectedValue(new Error('postgres://secret'));
  state.end.mockResolvedValue(undefined);
  const failure = postgresDriver.connect({ url: 'postgres://secret' }, { signal: signal() });
  await expect(failure).rejects.toThrow('Postgres client connection failed');
  await expect(failure).rejects.not.toThrow('secret');
  expect(state.end).toHaveBeenCalledOnce();
});

it('closes the client when the connection attempt is cancelled', async () => {
  state.connect.mockReturnValue(new Promise(() => {}));
  state.end.mockResolvedValue(undefined);
  const controller = new AbortController();
  const result = postgresDriver.connect(
    { url: 'postgres://secret' },
    { signal: controller.signal },
  );
  await vi.waitFor(() => expect(state.connect).toHaveBeenCalledOnce());
  controller.abort();
  await expect(result).rejects.toBeDefined();
  expect(state.end).toHaveBeenCalledOnce();
});
