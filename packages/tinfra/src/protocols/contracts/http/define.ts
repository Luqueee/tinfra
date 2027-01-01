import type { StandardSchemaV1 } from '@standard-schema/spec';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpInput {
  readonly path?: StandardSchemaV1;
  readonly query?: StandardSchemaV1;
  readonly headers?: StandardSchemaV1;
  readonly body?: StandardSchemaV1;
}

/** An executable HTTP operation: `{id}` route, located inputs and one schema per status. */
export interface HttpOperation {
  readonly method: HttpMethod;
  readonly path: string;
  readonly input?: HttpInput;
  /** `undefined` declares an empty body. */
  readonly responses: Readonly<Record<number, StandardSchemaV1 | undefined>>;
}

export type HttpContract = Readonly<Record<string, HttpOperation>>;

export function defineOperations<const TContract extends HttpContract>(
  contract: TContract,
): TContract {
  return contract;
}

// Keys of a contract typed from dynamic input are unknown, so only the runtime can compare them.
type SharedIds<A, B> = string extends keyof A | keyof B ? never : keyof A & keyof B;

/** Joins two contracts with disjoint operation IDs; an ID in both is rejected even when identical. */
export function mergeOperations<const A extends HttpContract, const B extends HttpContract>(
  first: A,
  second: B & Readonly<Record<SharedIds<A, B>, never>>,
): A & B {
  for (const name of Object.keys(second))
    if (Object.hasOwn(first, name)) throw new TypeError(`Duplicate HTTP operation: ${name}`);
  return { ...first, ...second };
}
