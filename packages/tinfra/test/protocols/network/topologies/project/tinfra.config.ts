// The only thing that differs between the four cells: what runs Checkout and what runs Billing.
import { join } from 'node:path';
import { ref, tinfra } from 'tinfra';
import type { Input } from 'tinfra';
import { docker } from 'tinfra/engines';
import { http } from 'tinfra/protocols';
import { container, network, postgres, service } from 'tinfra/resources';
import { Pool } from 'pg';
import { z } from 'zod';

export const contract = http.define({
  createOrder: {
    method: 'POST',
    path: '/orders',
    input: {
      headers: z.object({ 'idempotency-key': z.string() }),
      body: z.object({ totalCents: z.number() }),
    },
    responses: {
      201: z.object({ orderId: z.number(), invoiceId: z.number() }),
      502: z.object({ error: z.string() }),
    },
  },
});

// The services, which the outer test copies from `app/` for this run.
const app = process.env.TOPOLOGY_APP ?? '';
// Where the containers of this run find the sources: it also tells them apart from any other.
const mounted = `/app-${process.env.TOPOLOGY_RUN}`;

/**
 * A container on the host network listens on a port of the host, which the project has to choose.
 * Each test worker gets its own pair, below the range that the system hands out on its own.
 */
const portOf = (side: number) =>
  Number(process.env.TOPOLOGY_PORTS) + 2 * Number(process.env.VITEST_POOL_ID ?? 0) + side;

const ready = { type: 'http', path: '/health', timeoutMs: 60_000 } as const;

function workload(kind: string | undefined, side: number) {
  if (kind === 'process') {
    return (file: string, env: Record<string, Input>) =>
      service({
        command: ['bun', join(app, file)],
        listen: { env: 'PORT' },
        env,
        ready,
        endpoints: { url: { protocol: 'http' } },
      });
  }
  if (kind !== 'container') throw new Error(`Unknown topology: ${kind}`);
  const port = portOf(side);
  return (file: string, env: Record<string, Input>) =>
    container({
      image: 'oven/bun:1.5.0-alpine',
      command: ['bun', `${mounted}/${file}`],
      network: 'host',
      env: { ...env, PORT: String(port) },
      mounts: [{ type: 'bind', source: app, target: mounted, readOnly: true }],
      endpoints: { url: { protocol: 'http', port } },
      ready,
    });
}

const billingRuns = workload(process.env.TOPOLOGY_BILLING, 0);
const checkoutRuns = workload(process.env.TOPOLOGY_CHECKOUT, 1);

export default tinfra
  .use(docker())
  .bind(
    'db',
    postgres({
      container: { image: 'postgres:17' },
      migrate: ['bun', join(app, 'schema.mjs')],
    }),
    { isolate: 'test' },
  )
  .bind('billing', ({ db }) => billingRuns('billing.mjs', { DATABASE_URL: ref(db, 'url') }))
  .bind('net', ({ billing }) => network({ services: { billing: ref(billing, 'url') } }))
  .bind(
    'checkout',
    ({ db, net }) =>
      checkoutRuns('checkout.mjs', {
        DATABASE_URL: ref(db, 'url'),
        BILLING_URL: ref(net, 'billing'),
      }),
    { client: http.bind(contract) },
  )
  .value('sql', ({ db }) => new Pool({ connectionString: db.url }), {
    scope: 'test',
    needs: ['db'],
    dispose: (pool) => pool.end(),
  });
