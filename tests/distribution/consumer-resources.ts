import type {
  ContainerBuild,
  ContainerConnection,
  ContainerOverrides,
  ContainerResourceFactory,
  ContainerResourceSpec,
  DockerOptions,
  PostgresOptions,
  RedisOptions,
  checkResourceSpec,
  defineContainerResource,
  docker,
  testcontainers,
  postgres,
  redis,
} from 'tinfra';
import type {
  ColumnSchema as FacadeColumnSchema,
  ColumnType as FacadeColumnType,
  RelationalClient as FacadeDatabaseClient,
  DatabaseSchema as FacadeDatabaseSchema,
  Importer as FacadeImporter,
  Key as FacadeKey,
  Where as FacadeWhere,
  SchemaSource as FacadeSchemaSource,
  TableSchema as FacadeTableSchema,
  Bindings,
  ClientBinding,
  Handles,
  Host,
  IntrospectOptions,
  IntrospectResult,
  Tinfra,
  TinfraRegister,
  TinfraTest,
  TinfraTestOptions,
  Names,
  NoBindings,
  ResourceBinding,
  Row,
  Runner,
  RunnerTest,
  TestContext,
  Scope,
  ScopeKind,
  Selected,
  SessionOutputs,
  StartOptions,
  ValueBinding,
  ValueOf,
  ValueOptions,
  Values,
  container as facadeContainer,
  external as facadeExternal,
  handle as facadeHandle,
  tinfra,
  ref as facadeRef,
  service as facadeService,
} from 'tinfra';
import type { nodeTest } from 'tinfra/node-test';
import type { vitest } from 'tinfra/vitest';
import type {
  buildFailure,
  container,
  external,
  imageTag,
  handle,
  isRow,
  plan,
  reapOrphans,
  ref,
  runContainerConformance,
  select,
  service,
  validateHostPorts,
  withSession,
  AcquireContext,
  Address,
  BindingRef,
  BuildOptions,
  BuildSpec,
  Capabilities,
  ContainerOptions,
  ContainerPlugin,
  ContainerRuntime,
  ContainerOutputs,
  ContainerConformanceCheck,
  ContainerConformanceOptions,
  ColumnSchema,
  ColumnType,
  ContainerSpec,
  ProgressEvent,
  CycleError,
  RelationalClient,
  DatabaseSchema,
  Key,
  Where,
  Environment,
  Handle,
  Importer,
  Lease,
  Provider,
  Ref,
  Resource,
  ResourceError,
  ResourceRef,
  RunningContainer,
  Row as RuntimeRow,
  SchemaSource,
  TableSchema,
  ServiceObserver,
  ServiceOptions,
  Session,
  SessionOptions,
  SocketReady,
  StartedReady,
} from 'tinfra';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

type Users = {
  readonly columns: { readonly id: { readonly type: 'number'; readonly nullable: false } };
  readonly primaryKey: readonly ['id'];
};
export type IntrospectExports = [IntrospectOptions, IntrospectResult];
export const facadeSchema: Same<
  [
    FacadeColumnSchema,
    FacadeColumnType,
    FacadeDatabaseSchema,
    FacadeSchemaSource,
    FacadeTableSchema,
    FacadeDatabaseClient<{ users: Users }>,
    FacadeKey<Users>,
    FacadeWhere<Users>,
    FacadeImporter,
    Row<Users>,
  ],
  [
    ColumnSchema,
    ColumnType,
    DatabaseSchema,
    SchemaSource,
    TableSchema,
    RelationalClient<{ users: Users }>,
    Key<Users>,
    Where<Users>,
    Importer,
    RuntimeRow<Users>,
  ]
> = true;
export const rowShape: Same<Row<Users>, { readonly id: number }> = true;

export type RuntimeExports = [
  typeof plan,
  typeof ref,
  typeof withSession,
  typeof runContainerConformance,
  typeof reapOrphans,
  typeof validateHostPorts,
  typeof handle,
  typeof isRow,
  typeof container,
  typeof external,
  typeof select,
  typeof service,
  [typeof imageTag, typeof buildFailure, BuildSpec, BuildOptions, ProgressEvent],
  [AcquireContext, Address, BindingRef, Capabilities, ContainerOptions, ContainerOutputs],
  [Handle, ResourceRef, NoBindings],
  [ServiceOptions & { readonly ready: StartedReady }, ServiceObserver, SocketReady],
  ContainerConformanceCheck,
  ContainerConformanceOptions,
  ContainerSpec,
  CycleError,
  Lease<{ url: string }>,
  Provider<unknown, { url: string }>,
  [Ref, Resource, ResourceError, RunningContainer, Session],
];
export const environment: Same<Parameters<typeof plan>[0], Environment> = true;
export const sessionOptions: Same<
  NonNullable<Parameters<typeof withSession>[2]>,
  SessionOptions
> = true;
export const outputs: Same<keyof ContainerOutputs<'url'>, 'host' | 'port' | 'address' | 'url'> =
  true;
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
  Parameters<typeof postgres>[0],
  (PostgresOptions & ContainerOverrides) | undefined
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
  ContainerBuild<'url'>,
  ContainerResourceSpec<RedisOptions, 'url'>,
  ContainerResourceFactory<RedisOptions, 'url'>,
];
export const redisOptions: Same<
  Parameters<typeof redis>[0],
  (RedisOptions & ContainerOverrides) | undefined
> = true;
type Db = { readonly db: ResourceBinding<{ url: string }> };
export type FacadeExports = [
  typeof tinfra,
  typeof facadeContainer,
  typeof facadeExternal,
  typeof facadeHandle,
  typeof facadeRef,
  typeof facadeService,
  Bindings,
  Handles<Db>,
  Host,
  ClientBinding<{ readonly url: string }, number>,
  Names<Db>,
  SessionOutputs,
  Tinfra<Db>,
  Scope<Db, 'db'>,
  ScopeKind,
  Selected<Db, 'db'>,
  StartOptions,
  ValueBinding<number, 'test'>,
  ValueOf<ResourceBinding<{ url: string }>>,
  ValueOptions<'test', readonly ['db']>,
  Values<Db>,
];
export const facadeResources: Same<typeof facadeExternal, typeof external> = true;
export type VitestExports = [
  typeof vitest,
  typeof nodeTest,
  TinfraRegister<Db, { timeout?: number }>,
  TinfraTest<Db, { timeout?: number }>,
  TinfraTestOptions<['db'], { timeout?: number }>,
  Runner<{ timeout?: number }>,
  RunnerTest<{ timeout?: number }>,
  TestContext,
];
