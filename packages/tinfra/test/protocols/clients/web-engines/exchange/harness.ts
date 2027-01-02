import { afterAll, beforeAll } from 'vitest';
import type { WebDriver } from '../../../../../src/protocols/clients/web/driver';
import { closeAll, json, opened, send, startOrigin } from './origin';

const routes: Parameters<typeof startOrigin>[0] = {
  '/orders': json(201, { orderId: 7 }, 300),
  '/cart': (_request, response) => void response.writeHead(204).end(),
  '/payments/authorize': json(200, { accepted: true }, 100),
  '/refused': json(409, { reason: 'stock' }),
  '/teapot': json(418, {}),
  '/broken': (_request, response) => send(response, 201, '{"orderId":'),
  '/moved': (_request, response) => void response.writeHead(307, { location: '/orders' }).end(),
  '/slow': json(201, { orderId: 1 }, 600),
  '/gated': (_request, response) => arrived(() => send(response, 201, '{"orderId":1}')),
};

let arrived: (release: () => void) => void = () => undefined;
/** The next `/gated` request the origin receives, as the function that answers it. */
export const arrival = () => new Promise<() => void>((resolve) => (arrived = resolve));

/** One origin and one browser for a suite; every page starts with an empty ledger. */
export function harness(driver: () => WebDriver) {
  let origin: Awaited<ReturnType<typeof startOrigin>>;
  let browser: Awaited<ReturnType<typeof opened>>;
  beforeAll(async () => {
    origin = await startOrigin(routes);
    browser = await opened(driver(), origin.url);
  }, 120_000);
  afterAll(async () => {
    await closeAll(browser?.close(), origin?.close());
  });
  return {
    fresh: async () => {
      const page = await browser.page();
      origin.ledger.length = 0;
      return page;
    },
    ledger: () => origin.ledger,
  };
}
