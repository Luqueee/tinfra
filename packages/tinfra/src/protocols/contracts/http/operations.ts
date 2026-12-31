import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { HttpInput, HttpMethod } from './define';

/** An executable HTTP operation: `{id}` route, located inputs and one schema per status. */
export interface ExecutableOperation {
  readonly method: HttpMethod;
  readonly path: string;
  readonly input?: HttpInput;
  /** `undefined` declares an empty body. */
  readonly responses: Readonly<Record<number, StandardSchemaV1 | undefined>>;
}

export type ExecutableContract = Readonly<Record<string, ExecutableOperation>>;

export function defineOperations<const TContract extends ExecutableContract>(
  contract: TContract,
): TContract {
  return contract;
}

// Keys of a contract typed from dynamic input are unknown, so only the runtime can compare them.
type SharedIds<A, B> = string extends keyof A | keyof B ? never : keyof A & keyof B;

/** Joins two contracts with disjoint operation IDs; an ID in both is rejected even when identical. */
export function mergeOperations<
  const A extends ExecutableContract,
  const B extends ExecutableContract,
>(first: A, second: B & Readonly<Record<SharedIds<A, B>, never>>): A & B {
  for (const name of Object.keys(second))
    if (Object.hasOwn(first, name)) throw new TypeError(`Duplicate HTTP operation: ${name}`);
  return { ...first, ...second };
}
