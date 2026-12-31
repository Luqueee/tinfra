import type {
  Tinfra,
  TinfraTest,
  TinfraTestOptions,
  ScopeKind,
  SessionOutputs,
  StartOptions,
  ValueOptions,
  tinfra,
  ref as facadeRef,
  ref,
  withSession,
  CycleError,
  Ref,
  Resource,
  ResourceError,
} from 'tinfra';
import type {
  PostgresOptions,
  RedisOptions,
  postgres,
  redis,
  container as facadeContainer,
  external as facadeExternal,
  service as facadeService,
  container,
  external,
  service,
  ContainerOptions,
  ContainerOutputs,
  ServiceObserver,
  ServiceOptions,
} from 'tinfra/resources';
import type { ContainerConnection, DockerOptions, docker, testcontainers } from 'tinfra/engines';
import type {
  RelationalClient as FacadeDatabaseClient,
  DatabaseSchema as FacadeDatabaseSchema,
  Where as FacadeWhere,
  TableSchema as FacadeTableSchema,
  Row,
  isRow,
  RelationalClient,
  DatabaseSchema,
  Where,
  Row as RuntimeRow,
  TableSchema,
} from 'tinfra/protocols';
import type {
  ContainerResourceSpec,
  checkResourceSpec,
  defineContainerResource,
  Importer as FacadeImporter,
  SchemaSource as FacadeSchemaSource,
  Runner,
  RunnerTest,
  handle as facadeHandle,
  handle,
  conformance,
  AcquireContext,
  BuildSpec,
  Capabilities,
  ContainerPlugin,
  ContainerRuntime,
  ContainerSpec,
  Handle,
  Importer,
  Lease,
  Provider,
  RunningContainer,
  SchemaSource,
} from 'tinfra/adapters';
import type {
  Host,
  IntrospectOptions,
  IntrospectResult,
  Scope,
  infra,
  Environment,
  Session,
  SessionOptions,
} from 'tinfra/project';
import type { nodeTest } from 'tinfra/node-test';
import type { vitest } from 'tinfra/vitest';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

type Users = {
  readonly columns: { readonly id: { readonly type: 'number'; readonly nullable: false } };
  readonly primaryKey: readonly ['id'];
};
export type IntrospectExports = [IntrospectOptions, IntrospectResult];
export const facadeSchema: Same<
  [
    FacadeDatabaseSchema,
    FacadeSchemaSource,
    FacadeTableSchema,
    FacadeDatabaseClient<{ users: Users }>,
    FacadeWhere<Users>,
    FacadeImporter,
    Row<Users>,
  ],
  [
    DatabaseSchema,
    SchemaSource,
    TableSchema,
    RelationalClient<{ users: Users }>,
    Where<Users>,
    Importer,
    RuntimeRow<Users>,
  ]
> = true;
export const rowShape: Same<Row<Users>, { readonly id: number }> = true;

export type RuntimeExports = [
  typeof infra.plan,
  typeof ref,
  typeof withSession,
  typeof conformance.container,
  typeof infra.reapOrphans,
  typeof handle,
  typeof isRow,
  typeof container,
  typeof external,
  typeof infra.select,
  typeof service,
  [BuildSpec],
  [AcquireContext, Capabilities, ContainerOptions, ContainerOutputs],
  [Handle],
  [ServiceOptions, ServiceObserver],
  ContainerSpec,
  CycleError,
  Lease<{ url: string }>,
  Provider<unknown, { url: string }>,
  [Ref, Resource, ResourceError, RunningContainer, Session],
];
export const environment: Same<Parameters<typeof infra.plan>[0], Environment> = true;
export const sessionOptions: Same<
  NonNullable<Parameters<typeof withSession>[2]>,
  SessionOptions
> = true;
export const outputs: Same<
  keyof ContainerOutputs<'dsn', { api: { protocol: 'http'; port: 8080 } }>,
  'api' | 'dsn'
> = true;
export const byBinding: Same<
  ReturnType<typeof ref<{ url: string }, unknown, 'url'>>,
  Ref<'url'>
> = true;

export type ContainersExports = [typeof docker, typeof testcontainers, ContainerConnection];
export const testcontainersRuntime: Same<ReturnType<typeof testcontainers>, ContainerPlugin> = true;
export const dockerOptions: Same<Parameters<typeof docker>[0], DockerOptions | undefined> = true;
export const dockerRuntime: Same<ReturnType<typeof docker>, ContainerPlugin> = true;
export const dockerIsARuntime: Same<
  ContainerPlugin extends ContainerRuntime ? true : false,
  true
> = true;

type OutputsOf<R> = R extends Resource<infer O, infer _Config> ? keyof O : never;
export type PostgresExports = [typeof postgres, PostgresOptions];
export const postgresOptions: Same<
  Pick<NonNullable<Parameters<typeof postgres>[0]>, keyof PostgresOptions>,
  PostgresOptions
> = true;
export const postgresOutputs: Same<
  OutputsOf<ReturnType<typeof postgres>>,
  'host' | 'port' | 'address' | 'url'
> = true;

export type ContainerResourceExports = [
  typeof defineContainerResource,
  typeof checkResourceSpec,
  typeof redis,
  RedisOptions,
  ContainerResourceSpec<RedisOptions, 'url'>,
];
export const redisOptions: Same<
  Pick<NonNullable<Parameters<typeof redis>[0]>, keyof RedisOptions>,
  RedisOptions
> = true;
export const bindDb = (t: typeof tinfra, make: typeof external) => t.bind('db', make({ url: 'u' }));
type Db = ReturnType<typeof bindDb> extends Tinfra<infer B> ? B : never;
export type FacadeExports = [
  typeof tinfra,
  typeof facadeContainer,
  typeof facadeExternal,
  typeof facadeHandle,
  typeof facadeRef,
  typeof facadeService,
  Host,
  SessionOutputs,
  Tinfra<Db>,
  Scope<Db, 'db'>,
  ScopeKind,
  StartOptions,
  ValueOptions<'test', readonly ['db']>,
];
export const facadeResources: Same<typeof facadeExternal, typeof external> = true;
export type VitestExports = [
  typeof vitest,
  typeof nodeTest,
  TinfraTest<Db, { timeout?: number }>,
  TinfraTestOptions<['db'], { timeout?: number }>,
  Runner<{ timeout?: number }>,
  RunnerTest<{ timeout?: number }>,
];
