import { tinfra } from 'tinfra';
import { mongo, postgres } from 'tinfra/resources';
import type { DataClient, DataResource, ObjectId } from 'tinfra/resources';
import type {
  CollectionById,
  CollectionFirst,
  Collections,
  NamedRow,
  Sql,
  SqlOne,
  SqlValue,
} from 'tinfra/protocols';
import type {
  DataClient as AdapterDataClient,
  DataResource as AdapterDataResource,
  DocumentResourceFactory,
  RelationalResourceFactory,
  KeyValueResourceFactory,
  SqlDriver,
} from 'tinfra/adapters';
import type {
  MicrosandboxOptions,
  NestletCapabilityError,
  SshDockerOptions,
  WorkspaceConfig,
  WorkspaceConnection,
  WorkspaceEndpoint,
  WorkspaceFactory,
  WorkspaceHttpOptions,
  WorkspaceInstance,
  WorkspaceRuntime,
  microsandbox,
  nestlet,
  runWorkspaceRuntimeConformance,
  sshDocker,
  workspaces,
} from '@tinfra/workspaces';
import type { dragonfly, mysql, MysqlOptions, RedisOptions, redis, valkey } from 'tinfra/resources';
import type {
  KeyValueClient as FacadeKeyValueClient,
  ConstraintViolation,
  Insert,
  KeyValueClient,
  SqlQuery,
} from 'tinfra/protocols';
import type {
  drivers,
  defineKeyValueDriver,
  defineRelationalDriver,
  conformance,
  ConstraintInfo,
  CountStatement,
  Dialect,
  InsertStatement,
  IsolationSpec,
  KeyValueConnection,
  KeyValueDriver,
  KeyValueDriverSpec,
  RelationalConnection,
  RelationalDriver,
  RelationalDriverSpec,
  SelectStatement,
} from 'tinfra/adapters';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

export type PostgresDriverExports = [typeof drivers.postgres, typeof drivers.postgresIsolation];
export type MysqlDriverExports = [typeof drivers.mysql, typeof drivers.mysqlIsolation];
export const initialize: MysqlOptions = { migrate: ['./initialize'] };
export const resume: MysqlOptions = {
  migrate: { command: ['./migrate'], history: 'migrator' },
};
// @ts-expect-error a migration command is not evidence that replaying it is safe
export const unsafe: MysqlOptions = { migrate: { command: ['./migrate'] } };
// @ts-expect-error startup now owns preparation
export const twice: MysqlOptions = { migrate: ['./migrate'], migrateOn: 'start' };
export type KeyValueExports = [
  typeof defineKeyValueDriver,
  typeof drivers.keyValueClient,
  typeof conformance.keyValue,
  [KeyValueClient, KeyValueConnection],
  [KeyValueDriver, KeyValueDriverSpec<null>],
];
export const facadeKeyValue: Same<FacadeKeyValueClient, KeyValueClient> = true;
export type KeyValueInspection = [
  Same<
    Parameters<KeyValueClient['keys']>,
    [pattern?: string, options?: { readonly limit?: number; readonly partial?: boolean }]
  >,
  Same<ReturnType<KeyValueClient['keys']>, Promise<readonly string[]>>,
  Same<ReturnType<KeyValueClient['ttl']>, Promise<number | null | undefined>>,
  Same<ReturnType<KeyValueClient['database']>, Promise<KeyValueClient>>,
  Same<Awaited<ReturnType<KeyValueConnection['ttl']>>, number>,
  Same<Parameters<NonNullable<KeyValueConnection['select']>>, [database: number]>,
  Same<NonNullable<Parameters<typeof conformance.keyValue>[1]['databases']>, boolean>,
];
export type RedisExports = [
  typeof drivers.redis,
  typeof redis,
  typeof valkey,
  typeof dragonfly,
  RedisOptions,
];
export type MysqlResourceExports = [typeof mysql, MysqlOptions];
export type DatabaseExports = [
  typeof drivers.relationalClient,
  typeof drivers.relationalSchemaSource,
  typeof defineRelationalDriver,
  typeof ConstraintViolation,
  typeof drivers.relationalIsolation,
  typeof conformance.relational,
  RelationalConnection,
  RelationalDriver,
  CountStatement,
  SelectStatement,
  InsertStatement,
  [Dialect, SqlQuery, ConstraintInfo],
  [RelationalDriverSpec<null>, IsolationSpec<null>],
];

type Users = {
  readonly columns: {
    readonly id: { readonly type: 'number'; readonly nullable: false; readonly default: true };
    readonly name: { readonly type: 'string'; readonly nullable: false };
  };
  readonly primaryKey: readonly ['id'];
};
// A column with a database default is optional; one without is required.
export const insertShape: Same<
  Insert<Users>,
  { readonly name: string; readonly id?: number }
> = true;

type Workspace<T> = T extends WorkspaceRuntime<infer W> ? W : never;
type Runtime<T> = WorkspaceRuntime<Workspace<T>>;
export type WorkspaceExports = [
  Same<ReturnType<typeof nestlet>, Runtime<ReturnType<typeof nestlet>>>,
  Same<InstanceType<typeof NestletCapabilityError>['capability'], 'nat' | 'tcp_forward'>,
  Same<ReturnType<typeof sshDocker>, Runtime<ReturnType<typeof sshDocker>>>,
  Same<Parameters<typeof sshDocker>[1], SshDockerOptions | undefined>,
  Same<ReturnType<typeof microsandbox>, Runtime<ReturnType<typeof microsandbox>>>,
  Same<Parameters<typeof microsandbox>[0], MicrosandboxOptions | undefined>,
  Same<ReturnType<typeof workspaces<number>>, WorkspaceFactory<number>>,
  Same<Awaited<ReturnType<WorkspaceRuntime<number>['connect']>>, WorkspaceConnection<number>>,
  Same<Awaited<ReturnType<WorkspaceConnection<number>['acquire']>>, WorkspaceInstance>,
  Same<Awaited<ReturnType<WorkspaceInstance['ready']>>, WorkspaceEndpoint>,
  Same<Parameters<WorkspaceFactory<number>>[1], WorkspaceHttpOptions | undefined>,
  Same<ReturnType<WorkspaceFactory<number>>['config'], WorkspaceConfig<number>>,
  Same<ReturnType<typeof runWorkspaceRuntimeConformance<number>>[number]['name'], string>,
  Same<Parameters<typeof runWorkspaceRuntimeConformance<number>>[1]['spec'], number>,
];

const schema = {
  users: { columns: { id: { type: 'number', nullable: false } }, primaryKey: ['id'] },
} as const;
const data = tinfra
  .bind('db', postgres({ schema }))
  .bind('documents', mongo({ database: 'app' }))
  .bind('untyped', postgres())
  .bind('nameless', mongo());

/** What the installed types give a test for each way of declaring data. */
export async function reads(): Promise<void> {
  await using env = await data.start({ needs: ['db', 'documents', 'untyped', 'nameless'] });
  const { db, documents, untyped, nameless } = env.values;
  const user: { readonly id: number } | undefined = await db.client.get('users', 1);
  // @ts-expect-error -- not a table of the schema
  await db.client.find('missing');
  await untyped.client.sql`SELECT ${user?.id ?? 0}`;
  // @ts-expect-error -- without `schema` there are no tables
  await untyped.client.find('users');
  const document = await documents.client.first('users');
  const id: string | number | boolean | ObjectId | undefined = document?.['_id'];
  // @ts-expect-error -- without `database` there is no client
  await nameless.client.find('users', { id });
}

/** The names a project's declarations may write for what it inferred. */
export type Named = [
  DataClient<null>,
  DataResource<null>,
  AdapterDataClient<null>,
  AdapterDataResource<null>,
  [Collections<undefined, ObjectId>, CollectionById<undefined, ObjectId>],
  CollectionFirst<undefined, ObjectId>,
  [Sql<NamedRow>, SqlOne<NamedRow>, SqlValue, SqlDriver],
  DocumentResourceFactory<never, string, unknown, string, never>['spec'],
  RelationalResourceFactory<never, string, unknown, string, never>['spec'],
  KeyValueResourceFactory<never, string, unknown, string, KeyValueConnection>['spec'],
];
