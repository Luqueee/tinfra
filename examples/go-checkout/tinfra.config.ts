import { fileURLToPath } from 'node:url';
import { tinfra, ref } from 'tinfra';
import { network, postgres, service } from 'tinfra/resources';
import { docker } from 'tinfra/engines';
import { http } from 'tinfra/protocols';
import { Pool } from 'pg';
import { z } from 'zod';
import { schema } from '#schema';

const contract = http.define({
  createOrder: {
    method: 'POST',
    path: '/orders',
    input: {
      headers: z.object({ 'idempotency-key': z.string().min(1) }),
      body: z.object({ totalCents: z.number().int().positive().max(2_147_483_647) }),
    },
    responses: {
      201: z.object({ orderId: z.number().int(), invoiceId: z.number().int() }),
      400: z.object({ error: z.string() }),
      409: z.object({ error: z.string() }),
      500: z.object({ error: z.string() }),
      502: z.object({ error: z.string() }),
    },
  },
});

const cwd = fileURLToPath(new URL('./go/', import.meta.url));
const ready = { type: 'http', path: '/health', timeoutMs: 120_000 } as const;
const t = tinfra
  .use(docker())
  .bind(
    'db',
    postgres({
      container: { image: 'postgres:17' },
      // The Go binary owns the DDL; `migrate` applies it without starting a service.
      migrate: [
        'env',
        'PGSSLMODE=disable',
        'go',
        '-C',
        'go',
        'run',
        '-mod=readonly',
        '.',
        'migrate',
      ],
      schema,
    }),
    { isolate: 'test' },
  )
  .bind('billing', ({ db }) =>
    service({
      cwd,
      command: ['go', 'run', '-mod=readonly', '.', 'billing'],
      listen: { env: 'PORT' },
      env: { DATABASE_URL: ref(db, 'url'), PGSSLMODE: 'disable' },
      ready,
    }),
  )
  // Checkout reaches Billing through this network, where a test can break the call.
  .bind('net', ({ billing }) => network({ services: { billing: ref(billing, 'url') } }), {
    fresh: 'test',
  })
  .bind(
    'checkout',
    ({ db, net }) =>
      service({
        cwd,
        command: ['go', 'run', '-mod=readonly', '.', 'checkout'],
        listen: { env: 'PORT' },
        env: {
          DATABASE_URL: ref(db, 'url'),
          BILLING_URL: ref(net, 'billing'),
          PGSSLMODE: 'disable',
        },
        ready,
        endpoints: { url: { protocol: 'http' } },
      }),
    { client: http.bind(contract) },
  )
  .value('sql', ({ db }) => new Pool({ connectionString: db.url }), {
    scope: 'test',
    needs: ['db'],
    dispose: (pool) => pool.end(),
  });

export default t;
