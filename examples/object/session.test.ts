import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
const seen: { admin?: string; scratch?: string } = {};

test('the first test records what it was given', ({ admin, scratch }) => {
  seen.admin = admin.id;
  seen.scratch = scratch;
});

test('the admin is shared, the scratch directory is not', ({ admin, scratch }) => {
  expect(admin.id).toBe(seen.admin);
  expect(scratch).not.toBe(seen.scratch);
});
