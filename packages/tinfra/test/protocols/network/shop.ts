import { open } from '../../../src/runtime/environment';
import { Fragile, network } from '../../../src/protocols/network';
import type { SurvivalReport } from '../../../src/protocols/network';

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

export const patience = 60;

/** A bank, a shop that charges through the network, and a scenario without small changes. */
export async function openShop(options?: ShopOptions) {
  const bank = createBank();
  const net = await open(network({ services: { bank: bank.answer } }));
  const buy = createShop(net.url.bank, options);
  const scenario = {
    example: 4200,
    changes: 0,
    run: buy,
    check: (id: string, total: number) => {
      const charged = bank.of(id);
      if (charged.join() !== String(total)) throw new Error(`charged [${charged.join()}]`);
    },
    patience,
  };
  return { bank, net, buy, scenario, [Symbol.asyncDispose]: () => net.close() };
}

/** The report of a scenario that must break. */
export async function fragile(survives: Promise<SurvivalReport>): Promise<SurvivalReport> {
  try {
    await survives;
  } catch (error) {
    if (error instanceof Fragile) return error.report;
    throw error;
  }
  throw new Error('Nothing broke');
}

/** `POST /charges reply lost`, or `twice at once`. */
export const summary = ({ broken }: SurvivalReport) =>
  broken.map(({ call, fault }) => (call ? `${call.operation} ${fault}` : fault));
