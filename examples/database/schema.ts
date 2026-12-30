import type { DatabaseSchema } from 'tinfra/protocols';

// Written by hand so a clean checkout type-checks without Docker. `schema.test.ts` fails if it
// stops matching what `tinfra introspect` writes to `.tinfra/db/schema.ts`.
export const schema = {
  memberships: {
    columns: {
      active: { type: 'boolean', nullable: false, default: true },
      team: { type: 'string', nullable: false },
      user_id: { type: 'number', nullable: false },
    },
    primaryKey: ['user_id', 'team'],
  },
  users: {
    columns: {
      bio: { type: 'string', nullable: true },
      created_at: { type: 'date', nullable: false, default: true },
      id: { type: 'number', nullable: false },
      name: { type: 'string', nullable: false },
    },
    primaryKey: ['id'],
  },
} as const satisfies DatabaseSchema;
