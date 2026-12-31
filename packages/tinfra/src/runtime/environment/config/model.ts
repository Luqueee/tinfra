import type {
  ExpressSourceOptions,
  FastifySourceOptions,
  FiberSourceOptions,
  GinSourceOptions,
  OpenApiSourceOptions,
  TypeSpecSourceOptions,
} from '../../../sources/core';

export interface TinfraSources {
  readonly express: ExpressSourceOptions;
  readonly fastify: FastifySourceOptions;
  readonly fiber: FiberSourceOptions;
  readonly gin: GinSourceOptions;
  readonly openapi: OpenApiSourceOptions;
  readonly typespec: TypeSpecSourceOptions;
  readonly descriptor: { readonly path: string; readonly methods?: readonly string[] };
  readonly web: { readonly path?: string; readonly driver?: 'playwright' | 'puppeteer' };
}

export type ServiceSource = {
  readonly [K in keyof TinfraSources]: { readonly kind: K } & TinfraSources[K];
}[keyof TinfraSources];
