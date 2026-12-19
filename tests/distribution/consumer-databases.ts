import type {
  MicrosandboxOptions,
  MicrosandboxWorkspace,
  NestletCapabilityError,
  NestletWorkspace,
  SshDockerOptions,
  SshDockerWorkspace,
  WorkspaceConfig,
  WorkspaceConformanceCheck,
  WorkspaceConformanceOptions,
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
import type { dragonfly, mysql, MysqlOptions, RedisOptions, redis, valkey } from 'tinfra';
import type {
  mysqlDriver,
  mysqlIsolation,
  redisDriver,
  postgresDriver,
  postgresIsolation,
} from 'tinfra';
import type { KeyValueClient as FacadeKeyValueClient } from 'tinfra';
import type {
  ConstraintViolation,
  defineKeyValueDriver,
  defineRelationalDriver,
  keyValueClient,
  keyValueSource,
  runKeyValueDriverConformance,
  relationalClient,
  relationalIsolation,
  relationalSchemaSource,
  runRelationalDriverConformance,
  ConstraintInfo,
  ConstraintKind,
  CountStatement,
  Dialect,
  Insert,
  InsertStatement,
  IsolatingSpec,
  IsolationSpec,
  KeyValueClient,
  KeyValueConformanceCheck,
  KeyValueConformanceOptions,
  KeyValueConnection,
  KeyValueDriver,
  KeyValueDriverSpec,
  KeyValueSource,
  RelationalConformanceCheck,
  RelationalConformanceOptions,
  RelationalConnection,
  RelationalDriver,
  RelationalDriverSpec,
  SelectStatement,
  SetOptions,
  SqlQuery,
} from 'tinfra';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

export type PostgresDriverExports = [typeof postgresDriver, typeof postgresIsolation];
export type MysqlDriverExports = [typeof mysqlDriver, typeof mysqlIsolation];
export type KeyValueExports = [
  typeof defineKeyValueDriver,
  typeof keyValueClient,
  typeof keyValueSource,
  typeof runKeyValueDriverConformance,
  [KeyValueClient, KeyValueConformanceCheck, KeyValueConformanceOptions, KeyValueConnection],
  [KeyValueDriver, KeyValueDriverSpec<null>, KeyValueSource, SetOptions],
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
  Same<NonNullable<KeyValueConformanceOptions['databases']>, boolean>,
];
export type RedisExports = [
  typeof redisDriver,
  typeof redis,
  typeof valkey,
  typeof dragonfly,
  RedisOptions,
];
export type MysqlResourceExports = [typeof mysql, MysqlOptions];
export type DatabaseExports = [
  typeof relationalClient,
  typeof relationalSchemaSource,
  typeof defineRelationalDriver,
  typeof ConstraintViolation,
  typeof relationalIsolation,
  typeof runRelationalDriverConformance,
  RelationalConformanceCheck,
  RelationalConformanceOptions,
  RelationalConnection,
  RelationalDriver,
  CountStatement,
  SelectStatement,
  InsertStatement,
  [Dialect, SqlQuery, ConstraintInfo, ConstraintKind],
  [RelationalDriverSpec<null>, IsolatingSpec<null>, IsolationSpec<null>],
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

export type WorkspaceExports = [
  Same<ReturnType<typeof nestlet>, WorkspaceRuntime<NestletWorkspace>>,
  Same<InstanceType<typeof NestletCapabilityError>['capability'], 'nat' | 'tcp_forward'>,
  Same<ReturnType<typeof sshDocker>, WorkspaceRuntime<SshDockerWorkspace>>,
  Same<Parameters<typeof sshDocker>[1], SshDockerOptions | undefined>,
  Same<ReturnType<typeof microsandbox>, WorkspaceRuntime<MicrosandboxWorkspace>>,
  Same<Parameters<typeof microsandbox>[0], MicrosandboxOptions | undefined>,
  Same<ReturnType<typeof workspaces<number>>, WorkspaceFactory<number>>,
  Same<Awaited<ReturnType<WorkspaceRuntime<number>['connect']>>, WorkspaceConnection<number>>,
  Same<Awaited<ReturnType<WorkspaceConnection<number>['acquire']>>, WorkspaceInstance>,
  Same<Awaited<ReturnType<WorkspaceInstance['ready']>>, WorkspaceEndpoint>,
  Same<Parameters<WorkspaceFactory<number>>[1], WorkspaceHttpOptions | undefined>,
  Same<ReturnType<WorkspaceFactory<number>>['config'], WorkspaceConfig<number>>,
  Same<
    ReturnType<typeof runWorkspaceRuntimeConformance<number>>,
    readonly WorkspaceConformanceCheck[]
  >,
  Same<WorkspaceConformanceOptions<number>['spec'], number>,
];
