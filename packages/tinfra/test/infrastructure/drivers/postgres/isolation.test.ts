import { afterEach, describe, expect, it, vi } from 'vitest';
import { postgresIsolation } from '../../../../src/infrastructure/drivers/postgres';

const state = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  end: vi.fn(),
  urls: [] as string[],
}));
vi.mock('pg', () => ({
  Client: class {
    constructor(options: { connectionString: string }) {
      state.urls.push(options.connectionString);
    }
    connect = state.connect;
    query = state.query;
    end = state.end;
  },
}));

const server = 'postgres://postgres:secret@127.0.0.1:5432/app';
const context = { session: 'aaaa-bbbb-cccc-dddd', signal: new AbortController().signal };
const database = (url: string | undefined) => new URL(url ?? '').pathname.slice(1);
const statements = () => state.query.mock.calls.map((call) => String(call[0]));

/** A server of the given version whose role may (or may not) create databases. */
function healthy(version = 170000, createdb = true) {
  state.connect.mockResolvedValue(undefined);
  state.end.mockResolvedValue(undefined);
  state.query.mockImplementation(async (sql: string) => {
    if (sql.includes('server_version_num')) return { rows: [{ n: version }] };
    if (sql.includes('rolcreatedb')) return { rows: [{ ok: createdb }] };
    if (sql.includes('pg_database'))
      return { rows: [{ datname: 'tinfra_aaaabbbbccccdddd_template' }] };
    return { rows: [] };
  });
}

afterEach(() => {
  vi.resetAllMocks();
  state.urls.length = 0;
});

describe('prepare', () => {
  it('creates an empty template named after the session and gives its URL to the migration', async () => {
    healthy();
    const isolation = postgresIsolation();
    const prepared = await isolation.prepare({ url: server }, context);
    const template = prepared.outputs['template'] ?? '';
    expect(template).toMatch(/^tinfra_aaaabbbbccccdddd_[0-9a-f]{8}_template$/);
    expect(statements()).toContain(`CREATE DATABASE "${template}"`);
    expect(database(isolation.templateUrl?.(prepared.outputs))).toBe(template);
  });

  it('removes the half-built template and reports why it failed', async () => {
    healthy();
    const answer = state.query.getMockImplementation();
    state.query.mockImplementation(async (sql: string): Promise<unknown> => {
      if (sql.startsWith('CREATE DATABASE')) throw new Error('disk full');
      return answer?.(sql);
    });
    await expect(postgresIsolation().prepare({ url: server }, context)).rejects.toThrow(
      'disk full',
    );
    expect(statements()).toContain(
      'DROP DATABASE IF EXISTS "tinfra_aaaabbbbccccdddd_template" WITH (FORCE)',
    );
  });

  it('refuses a server older than PostgreSQL 13 before creating anything', async () => {
    healthy(120000);
    await expect(postgresIsolation().prepare({ url: server }, context)).rejects.toThrow(
      'PostgreSQL 13 or later',
    );
    expect(statements().some((sql) => sql.startsWith('CREATE DATABASE'))).toBe(false);
  });

  it('names the missing privilege without the connection URL', async () => {
    healthy(170000, false);
    const error = await postgresIsolation()
      .prepare({ url: server }, context)
      .catch((cause: unknown) => cause);
    expect(String(error)).toContain('CREATEDB');
    expect(String(error)).not.toContain('secret');
  });

  it('drops everything with the session prefix when released', async () => {
    healthy();
    const prepared = await postgresIsolation().prepare({ url: server }, context);
    state.query.mockClear();
    await prepared.release({ signal: context.signal });
    expect(state.query).toHaveBeenCalledWith(expect.stringContaining('starts_with'), [
      prepared.outputs['template']?.slice(0, -'template'.length),
    ]);
    expect(statements()).toContain(
      'DROP DATABASE IF EXISTS "tinfra_aaaabbbbccccdddd_template" WITH (FORCE)',
    );
  });
});

describe('fork', () => {
  const prepared = { url: server, template: 'tinfra_aaaabbbbccccdddd_template' };

  it('copies the template into a uniquely named database and points the outputs at it', async () => {
    healthy();
    const [first, second] = await Promise.all([
      postgresIsolation().fork(prepared, { scope: 'test', signal: context.signal }),
      postgresIsolation().fork(prepared, { scope: 'test', signal: context.signal }),
    ]);
    expect(database(first.outputs['url'])).toMatch(/^tinfra_aaaabbbbccccdddd_[0-9a-f]{12}$/);
    expect(database(first.outputs['url'])).not.toBe(database(second.outputs['url']));
    expect(first.outputs).not.toHaveProperty('template');
    expect(new URL(first.outputs['url'] ?? '').password).toBe('secret');
    expect(
      statements().filter((sql) => sql.includes('TEMPLATE "tinfra_aaaabbbbccccdddd_template"')),
    ).toHaveLength(2);
  });

  it('drops only its own database, forcing connections closed', async () => {
    healthy();
    const copy = await postgresIsolation().fork(prepared, {
      scope: 'suite',
      signal: context.signal,
    });
    const name = new URL(copy.outputs['url'] ?? '').pathname.slice(1);
    state.query.mockClear();
    await copy.release({ signal: context.signal });
    expect(statements()).toEqual([`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`]);
  });

  it('says the template must be idle when PostgreSQL refuses to copy it', async () => {
    healthy();
    state.query.mockRejectedValueOnce(Object.assign(new Error('in use'), { code: '55006' }));
    await expect(
      postgresIsolation().fork(prepared, { scope: 'test', signal: context.signal }),
    ).rejects.toThrow('no other connections');
  });

  it('asks for the host to prepare when there is no template', async () => {
    healthy();
    await expect(
      postgresIsolation().fork({ url: server }, { scope: 'test', signal: context.signal }),
    ).rejects.toMatchObject({ code: 'missing_output' });
  });
});

describe('keep', () => {
  const prepared = { url: server, template: 'tinfra_aaaabbbbccccdddd_template' };

  it('declares that its copies can be kept and says where a copy is, without touching it', async () => {
    healthy();
    const isolation = postgresIsolation();
    expect(isolation.keeps).toBe(true);
    const copy = await isolation.fork(prepared, { scope: 'test', signal: context.signal });
    state.query.mockClear();
    expect(database(copy.keep?.())).toBe(database(copy.outputs['url']));
    expect(new URL(copy.keep?.() ?? '').password).toBe('secret');
    expect(state.query).not.toHaveBeenCalled();
  });

  it('lists the copies that remain, never the template', async () => {
    healthy();
    const live = await postgresIsolation().prepare({ url: server }, context);
    const template = live.outputs['template'] ?? '';
    const copy = `${template.slice(0, -'template'.length)}abc`;
    state.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('starts_with') ? [{ datname: template }, { datname: copy }] : [],
    }));
    const urls = await live.kept?.();
    expect(urls?.map(database)).toEqual([copy]);
  });
});
