import { fileURLToPath } from 'node:url';
import { tinfra, ref } from 'tinfra';
import type { Ref } from 'tinfra';
import { postgres, service } from 'tinfra/resources';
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
const checkoutService = (databaseUrl: Ref<'url'>, billingUrl: Ref<'url'>) =>
  service({
    cwd,
    command: ['go', 'run', '-mod=readonly', '.', 'checkout'],
    listen: { env: 'PORT' },
    env: {
      DATABASE_URL: databaseUrl,
      BILLING_URL: billingUrl,
      PGSSLMODE: 'disable',
    },
    ready,
    endpoints: { url: { protocol: 'http' } },
  });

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
  .bind('drop-reply', ({ billing }) =>
    service({
      cwd,
      command: ['go', 'run', '-mod=readonly', '.', 'drop-reply'],
      listen: { env: 'PORT' },
      env: { BILLING_URL: ref(billing, 'url') },
      ready,
    }),
  )
  .bind('checkout', ({ db, billing }) => checkoutService(ref(db, 'url'), ref(billing, 'url')), {
    client: http.bind(contract),
  })
  .value('sql', ({ db }) => new Pool({ connectionString: db.url }), {
    scope: 'test',
    needs: ['db'],
    dispose: (pool) => pool.end(),
  });

export default t;

export const lostReply = t.with({
  checkout: ({ db, 'drop-reply': proxy }) => checkoutService(ref(db, 'url'), ref(proxy, 'url')),
});
