import { z } from 'zod';
import type { ObservedPage } from '../../../../src/protocols/clients/web';
import type { WebOperation } from '../../../../src/protocols/clients/web/exchange';

const order = {
  method: 'POST',
  path: '/orders',
  responses: { 201: z.object({ orderId: z.number() }), 409: z.object({ reason: z.string() }) },
} as const;
const payment = {
  method: 'POST',
  path: '/payments/authorize',
  responses: { 200: z.object({ accepted: z.boolean() }) },
} as const;
const cart = { method: 'DELETE', path: '/cart', responses: { 204: z.undefined() } } as const;

const click = () => undefined;

export async function observed(page: ObservedPage) {
  const single = await page.observe(order, click, {
    request: { body: z.object({ totalCents: z.number() }) },
  });
  const total: number = single.request.body.totalCents;
  const accepted = single.expectStatus(201);
  const id: number = accepted.data.orderId;
  const wire: 201 | undefined = accepted.source === 'network' ? accepted.networkStatus : undefined;
  // @ts-expect-error 418 is not a declared status
  single.expectStatus(418);
  // @ts-expect-error no 200 is declared, so a 201 cannot be a revalidation
  const revalidated: boolean = accepted.source === 'revalidated';

  const plain = await page.observe(order, click);
  // @ts-expect-error no request schema, so no request body
  const absent: unknown = plain.request.body;

  const seen = await page.observe(order, click, { capture: 'metadata' });
  // @ts-expect-error metadata never exposes data
  const data: unknown = seen.data;

  const many = await page.observe({ order, cart, payment }, click, { timeoutMs: 1000 });
  const accept: boolean = many.payment.expectStatus(200).data.accepted;
  const nothing: undefined = many.cart.expectStatus(204).data;
  // @ts-expect-error each key keeps its own statuses
  many.cart.expectStatus(201);
  // @ts-expect-error a map takes no request schema
  await page.observe({ order }, click, { request: { body: z.string() } });
  // @ts-expect-error an empty map observes nothing
  await page.observe({}, click);
  return { total, id, wire, revalidated, absent, data, accept, nothing };
}

export async function either(page: ObservedPage, flag: boolean, widened: WebOperation) {
  const result = await page.observe(flag ? payment : cart, click);
  const status: 200 | 204 = result.status;
  const accept: boolean = result.expectStatus(200).data.accepted;
  const nothing: undefined = result.expectStatus(204).data;
  // @ts-expect-error neither operation declares 201
  result.expectStatus(201);
  const named = await page.observe({ either: flag ? payment : cart }, click);
  const keyed: 200 | 204 = named.either.status;
  // Statuses nobody declared give only the metadata, which reads nothing by status.
  const seen = await page.observe(widened, click, { capture: 'metadata' });
  // @ts-expect-error a widened operation cannot be validated by status
  await page.observe(widened, click);
  // @ts-expect-error nor in a map
  await page.observe({ widened }, click);
  return { status, accept, nothing, keyed, seen };
}
