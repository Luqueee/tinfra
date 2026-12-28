import type { Pool } from 'pg';

type Invoice = { invoiceId: number; key: string; totalCents: number };
type Order = Invoice & { orderId: number };

// Each scenario gets a fresh database, so extra rows would reveal duplicate writes.
export async function persisted(sql: Pool) {
  const invoices = await sql.query<Invoice>(
    'SELECT id AS "invoiceId", idempotency_key AS key, total_cents AS "totalCents" FROM invoices',
  );
  const orders = await sql.query<Order>(
    'SELECT id AS "orderId", invoice_id AS "invoiceId", idempotency_key AS key, total_cents AS "totalCents" FROM orders',
  );
  return { invoices: invoices.rows, orders: orders.rows };
}
