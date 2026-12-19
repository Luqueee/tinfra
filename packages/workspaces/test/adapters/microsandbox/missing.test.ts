import { expect, it, vi } from 'vitest';
import { microsandbox } from '../../../src';

vi.mock('microsandbox', () => {
  throw Object.assign(new Error('Cannot find package "microsandbox"'), {
    code: 'ERR_MODULE_NOT_FOUND',
  });
});

it('names the missing optional dependency when a workspace starts', async () => {
  const runtime = microsandbox();
  expect(runtime.kind).toBe('microsandbox');
  await expect(runtime.connect()).rejects.toThrow('Missing optional dependency "microsandbox"');
});
