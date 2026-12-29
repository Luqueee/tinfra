import type { Runner, TestContext } from 'tinfra';
import type { bunTest, BunTestOptions } from 'tinfra/bun-test';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// The Bun runner implements the same port as `vitest` and `nodeTest`, with Bun's own test options.
export const bunRunner: Same<typeof bunTest, Runner<BunTestOptions>> = true;
export const bunOptions: BunTestOptions = { timeout: 5_000, retry: 1 };
export const testSignal: Same<TestContext['signal'], AbortSignal> = true;
