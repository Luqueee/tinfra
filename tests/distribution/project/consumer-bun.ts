import type { TestContext } from 'tinfra';
import type { Runner } from 'tinfra/adapters';
import type { bunTest } from 'tinfra/bun-test';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// The Bun runner implements the same port as `vitest` and `nodeTest`, with Bun's own test options.
type Options = typeof bunTest extends Runner<infer O> ? O : never;
export const bunRunner: Same<typeof bunTest, Runner<Options>> = true;
export const bunOptions: Options = { timeout: 5_000, retry: 1 };
export const testSignal: Same<TestContext['signal'], AbortSignal> = true;
