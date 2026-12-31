import { afterEach, expect, it, vi } from 'vitest';
import { mysqlSql } from '../../../../src/infrastructure/drivers/mysql/driver';

const state = vi.hoisted(() => ({ execute: vi.fn(), end: vi.fn(), destroy: vi.fn() }));
vi.mock('mysql2/promise', () => ({ createConnection: async () => state }));
afterEach(() => vi.resetAllMocks());

const connect = () =>
  mysqlSql.connect({ url: 'mysql://127.0.0.1/app' }, { signal: new AbortController().signal });

it('ends the connection after a value that could not be bound: nothing is in flight', async () => {
  state.end.mockResolvedValue(undefined);
  const connection = await connect();
  const cyclic: Record<string, unknown> = {};
  cyclic['self'] = cyclic;
  await expect(
    connection.select({ table: 't', where: { a: cyclic }, orderBy: [] }),
  ).rejects.toThrow(TypeError);
  await connection[Symbol.asyncDispose]();
  expect(state.execute).not.toHaveBeenCalled();
  expect(state.end).toHaveBeenCalledOnce();
  expect(state.destroy).not.toHaveBeenCalled();
});

it('destroys the connection instead of waiting for a statement in flight', async () => {
  state.execute.mockReturnValue(new Promise(() => {}));
  const connection = await connect();
  void connection.sql(['SELECT SLEEP(30)'], []);
  await connection[Symbol.asyncDispose]();
  expect(state.destroy).toHaveBeenCalledOnce();
  expect(state.end).not.toHaveBeenCalled();
});
