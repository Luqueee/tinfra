import type { DatabaseSchema } from 'tinfra/protocols';

// Written by hand so a clean checkout type-checks without Docker. `schema.test.ts` fails if it
// stops matching what `tinfra introspect` reads after the Go migration runs.
export const schema = {
  invoices: {
    columns: {
      id: { type: 'number', nullable: false, default: true },
      idempotency_key: { type: 'string', nullable: false },
      total_cents: { type: 'number', nullable: false },
    },
    primaryKey: ['id'],
  },
  orders: {
    columns: {
      id: { type: 'number', nullable: false, default: true },
      idempotency_key: { type: 'string', nullable: false },
      invoice_id: { type: 'number', nullable: false },
      total_cents: { type: 'number', nullable: false },
    },
    primaryKey: ['id'],
  },
} as const satisfies DatabaseSchema;
