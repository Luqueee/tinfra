import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

// Both tests find the migrated `users` table, and neither sees the row of the other.
test('writes to its own database', { needs: ['db'] }, async ({ db }) => {
  // `created_at` has a database default: it is not passed and comes back in the stored row.
  const ana = await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(ana.created_at).toBeInstanceOf(Date);
  expect(await db.client.count('users')).toBe(1);
});

test('does not see the rows of another test', { needs: ['db'] }, async ({ db }) => {
  expect(await db.client.count('users')).toBe(0);
});

test(
  'a foreign key is enforced the same way on every database',
  { needs: ['db'] },
  async ({ db }) => {
    await expect(
      db.client.insert('memberships', { user_id: 99, team: 'core' }),
    ).rejects.toMatchObject({
      name: 'ConstraintViolation',
      kind: 'foreignKey',
    });
  },
);
