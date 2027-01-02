import { open } from '../../../src/runtime/environment';
import { httpFaults, network } from '../../../src/protocols/network';
import type { FaultRequest } from '../../../src/protocols/network';

export interface Charge {
  readonly order: string;
  readonly total: number;
}

/** A bank that charges once per `idempotency-key`, and always when there is none. */
export function createBank() {
  const charges: Charge[] = [];
  const keys = new Set<string>();
  const answer = async (request: Request) => {
    const [order = '', total] = (await request.text()).split(' ');
    const key = request.headers.get('idempotency-key');
    if (key === null || !keys.has(key)) charges.push({ order, total: Number(total) });
    if (key !== null) keys.add(key);
    return Response.json({ paid: true, note: 'secret-in-response' }, { status: 201 });
  };
  const of = (id: string) => charges.filter(({ order }) => order === id).map(({ total }) => total);
  return { answer, of };
}

export interface ShopOptions {
  /** Defect: a repeated purchase is a new charge. */
  readonly forgetsKey?: boolean;
  /** Defect: says that it charged when it did not. */
  readonly hidesErrors?: boolean;
}

/** An application that charges through the bank at `url`. */
export function createShop(url: string, { forgetsKey, hidesErrors }: ShopOptions = {}) {
  return async (id: string, total: number): Promise<Response> => {
    try {
      const response = await fetch(`${url}/charges?token=secret-in-query`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer secret-in-header',
          ...(!forgetsKey && { 'idempotency-key': id }),
        },
        body: `${id} ${total} secret-in-body`,
      });
      if (!response.ok) throw new Error('The bank refused');
      return Response.json({ id }, { status: 201 });
    } catch {
      return Response.json({ id }, { status: hidesErrors ? 201 : 502 });
    }
  };
}

/** The shop names the order first in what it sends to the bank. */
const mine = (request: FaultRequest, { id }: { readonly id: string }) =>
  typeof request.body === 'string' && request.body.startsWith(`${id} `);

interface Bought {
  readonly charged: readonly number[];
  readonly total: number;
}

/** A bank, a shop that charges through the network, and one purchase under every discovered fault. */
export async function openShop(options?: ShopOptions) {
  const bank = createBank();
  const net = await open(network({ services: { bank: bank.answer } }));
  const buy = createShop(net.url.bank, options);
  const faults = httpFaults(net, { when: mine });
  const scenario = {
    input: 4200,
    faults,
    run: ({ id, data }: { readonly id: string; readonly data: number }) => buy(id, data),
    read: ({ id, data }: { readonly id: string; readonly data: number }): Bought => ({
      charged: bank.of(id),
      total: data,
    }),
    verify: ({ result, state }: { readonly result: Response; readonly state: Bought }) => {
      const wanted = result.status === 201 ? String(state.total) : undefined;
      const charged = state.charged.join();
      if (wanted === undefined ? state.charged.length > 1 : charged !== wanted) {
        throw new Error(`charged [${charged}]`);
      }
    },
  };
  return { bank, net, buy, faults, scenario, [Symbol.asyncDispose]: () => net.close() };
}
