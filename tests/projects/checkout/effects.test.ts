import { execFile } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { scratch } from '../scratch';

// Needs Docker and Go, like the example whose reader it puts on trial.
const example = fileURLToPath(new URL('../../../examples/go-checkout/', import.meta.url));

/** Runs the example's own `retry.test.ts` against a database that does `write` on its own. */
async function recovery(write?: {
  readonly on: 'BEFORE' | 'AFTER';
  readonly body: string;
}): Promise<{ readonly passed: boolean; readonly output: string }> {
  const root = scratch('.checkout-effects-');
  try {
    cpSync(example, root, { recursive: true, filter: (path) => !path.includes('node_modules') });
    const source = join(root, 'go', 'main.go');
    const end = 'REFERENCES invoices(id)\n\t\t)';
    const original = readFileSync(source, 'utf8');
    expect(original).toContain(end);
    if (write) {
      const sql = `CREATE OR REPLACE FUNCTION defect() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN ${write.body}; RETURN NEW; END $$;
        CREATE OR REPLACE TRIGGER defect ${write.on} INSERT ON orders FOR EACH ROW
        WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION defect()`;
      writeFileSync(
        source,
        original.replace(end, () => `${end}; ${sql}`),
      );
    }
    return await new Promise((resolve) => {
      execFile(
        'node',
        ['--test', 'retry.test.ts'],
        { cwd: root, env: { ...process.env, FORCE_COLOR: '0' }, maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => resolve({ passed: !error, output: stdout + stderr }),
      );
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const invoice = (key: string) =>
  `INSERT INTO invoices (idempotency_key, total_cents) VALUES (${key}, NEW.total_cents)`;

it('passes the example as it is', async () => {
  const ran = await recovery();
  expect(ran.output).toContain('pass 1');
  expect(ran.passed).toBe(true);
}, 300_000);

it.each([
  ['an unlinked invoice', 'AFTER', invoice(`NEW.idempotency_key || ':unlinked'`)],
  [
    'an extra order',
    'AFTER',
    `INSERT INTO orders (idempotency_key, total_cents, invoice_id)
      VALUES (NEW.idempotency_key || ':again', NEW.total_cents, NEW.invoice_id)`,
  ],
  ['an unexpected key', 'BEFORE', `NEW.idempotency_key := 'other:' || NEW.idempotency_key`],
  ['a changed row', 'AFTER', 'UPDATE orders SET total_cents = total_cents + 1 WHERE id < NEW.id'],
  ['a deleted row', 'AFTER', 'DELETE FROM orders WHERE id < NEW.id'],
  ['a wrong ID', 'BEFORE', 'NEW.invoice_id := (SELECT min(id) FROM invoices)'],
] as const)(
  'fails on %s',
  async (_, on, body) => {
    const ran = await recovery({ on, body });
    expect(ran.output).toContain('AssertionError');
    expect(ran.passed).toBe(false);
  },
  300_000,
);
