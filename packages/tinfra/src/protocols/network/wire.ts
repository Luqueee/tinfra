import { request as requestHttp } from 'node:http';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { request as requestHttps } from 'node:https';
import { buffer } from 'node:stream/consumers';
import { Deferred, Effect } from 'effect';
import type { NetworkService, SurvivalTry } from './model';

export interface Message {
  readonly method: string;
  /** With its query. */
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

export interface Reply {
  readonly status: number;
  readonly headers: OutgoingHttpHeaders;
  readonly body: Uint8Array;
}

export const FAULTS = ['unreachable', 'reply lost', 'error 503'] as const;
export type Call = NonNullable<SurvivalTry['call']>;
export type Plan = Call & { readonly fault: (typeof FAULTS)[number] };

export interface How {
  /** The call to break. */
  readonly plan?: Plan;
  /** Two clients run at once: make their calls meet. */
  readonly twice?: boolean;
}

interface Attempt extends How {
  readonly id: string;
  /** Preparing: its calls are neither broken nor listed. */
  readonly given?: boolean;
  readonly calls: Call[];
  readonly waiting: Map<string, Deferred.Deferred<void>>;
  /** Whether the plan was carried out. */
  broke: boolean;
}

/** How long a call waits for its twin. */
const MEET_MS = 300;

const UNAVAILABLE: Reply = {
  status: 503,
  headers: { 'content-type': 'application/json', 'content-length': 2 },
  body: Buffer.from('{}'),
};

/** Losing the reply of a read is the same as not reaching the service. */
export const isRead = ({ operation }: Call) => /^(?:GET|HEAD|OPTIONS) /.test(operation);

/** The same for equal calls, whatever their turn. */
export const operationKey = ({ service, operation }: Call) => `${service} ${operation}`;

/** Whether the caller made the broken call again. */
export const repeated = ({ calls, plan }: Attempt) =>
  plan !== undefined &&
  calls.some((call) => operationKey(call) === operationKey(plan) && call.turn > plan.turn);

/** `/orders/42?x=1` is `/orders/:id`, so that every attempt makes the same calls. */
const generalize = (path: string, id: string) =>
  path
    .replace(/\?.*$/s, '')
    .split('/')
    .map((part) =>
      part.includes(id) || /^\d+$|\d.*[a-z].*\d|[0-9a-f-]{20,}/i.test(part) ? ':id' : part,
    )
    .join('/');

function record(attempt: Attempt, service: string, { method, path }: Message): Call {
  const call = { service, operation: `${method} ${generalize(path, attempt.id)}`, turn: 0 };
  call.turn = attempt.calls.filter((other) => operationKey(other) === operationKey(call)).length;
  attempt.calls.push(call);
  return call;
}

/** Holds a call until the same one of the other client arrives, for a short time. */
const meet = (waiting: Attempt['waiting'], key: string) =>
  Effect.gen(function* () {
    const twin = waiting.get(key);
    if (twin) {
      waiting.delete(key);
      yield* Deferred.succeed(twin, undefined);
      return;
    }
    const mine = yield* Deferred.make<void>();
    waiting.set(key, mine);
    yield* Effect.timeoutOption(Deferred.await(mine), MEET_MS);
    if (waiting.get(key) === mine) waiting.delete(key);
  });

const answer = <E>(attempt: Attempt, call: Call, forward: Effect.Effect<Reply, E>) =>
  Effect.gen(function* () {
    if (attempt.twice) yield* meet(attempt.waiting, operationKey(call));
    const { plan } = attempt;
    if (!plan || operationKey(plan) !== operationKey(call) || plan.turn !== call.turn) {
      return yield* forward;
    }
    attempt.broke = true;
    if (plan.fault === 'error 503') return UNAVAILABLE;
    if (plan.fault === 'reply lost') yield* forward;
    return undefined;
  });

/** Sees every call between services, and makes one of them fail when there is a plan. */
export class Wire {
  inFlight = 0;
  lastActivity = 0;
  #attempt: Attempt | undefined;
  readonly #past = new Set<string>();

  begin(attempt: How & { readonly id: string; readonly given?: boolean }): Attempt {
    if (this.#attempt && this.#attempt.id !== attempt.id) this.#past.add(this.#attempt.id);
    this.#attempt = { ...attempt, calls: [], waiting: new Map(), broke: false };
    return this.#attempt;
  }

  /** From now on calls only pass through; the ones being held go on. */
  readonly end = Effect.suspend(() => {
    const attempt = this.#attempt;
    this.#attempt = undefined;
    if (!attempt) return Effect.void;
    this.#past.add(attempt.id);
    const held = [...attempt.waiting.values()];
    return Effect.forEach(held, (one) => Deferred.succeed(one, undefined), { discard: true });
  });

  /** Answers `undefined` when the caller must not get any reply. */
  pass<E>(service: string, message: Message, forward: Effect.Effect<Reply, E>) {
    return Effect.suspend((): Effect.Effect<Reply | undefined, E> => {
      const attempt = this.#attempt;
      // A late call of an earlier attempt must not be broken or counted in this one.
      if (!attempt || this.#isLate(message)) return forward;
      this.#touch(1);
      return Effect.ensuring(
        attempt.given ? forward : answer(attempt, record(attempt, service, message), forward),
        Effect.sync(() => this.#touch(-1)),
      );
    });
  }

  #touch(calls: number): void {
    this.inFlight += calls;
    this.lastActivity = performance.now();
  }

  #isLate({ path, headers, body }: Message): boolean {
    if (this.#past.size === 0) return false;
    const content = `${path}\n${JSON.stringify(headers)}\n${body.toString('latin1')}`;
    return [...this.#past].some((id) => content.includes(id));
  }
}

/** A function that plays the part of a service. */
export type Handler = Extract<NetworkService, (request: Request) => unknown>;

export type Forward = (message: Message) => Effect.Effect<Reply, unknown>;

/** Headers that belong to one connection, not to the message. */
const HOP_BY_HOP = [
  'host',
  'expect',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

export function endToEnd(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const listed = (headers.connection ?? '').split(',').map((name) => name.trim().toLowerCase());
  const drop = new Set([...HOP_BY_HOP, ...listed]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !drop.has(name)));
}

/** Sends the bytes as they came, to a new connection: a reused one may already be closing. */
export const forwardTo = (address: string): Forward => {
  const { protocol, hostname, port, pathname } = new URL(address);
  const send = protocol === 'https:' ? requestHttps : requestHttp;
  const target = {
    protocol,
    hostname: hostname.replace(/^\[|\]$/g, ''),
    port,
    agent: false as const,
  };
  return ({ method, path, headers, body }) =>
    Effect.callback<Reply, unknown>((resume) => {
      const failed = (error: unknown) => resume(Effect.fail(error));
      const length = body.length > 0 && { 'content-length': body.length };
      const outgoing = send(
        {
          ...target,
          method,
          path: pathname.replace(/\/$/, '') + path,
          headers: { ...headers, ...length },
        },
        (response) => {
          buffer(response).then((content) => {
            const reply = {
              status: response.statusCode ?? 502,
              headers: endToEnd(response.headers),
            };
            resume(Effect.succeed({ ...reply, body: content }));
          }, failed);
        },
      );
      outgoing.once('error', failed);
      outgoing.end(body);
      return Effect.sync(() => outgoing.destroy());
    });
};

export const forwardToFunction =
  (service: Handler, address: () => string): Forward =>
  ({ method, path, headers, body }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const request = new Request(address() + path, {
          method,
          headers: Object.entries(headers).flatMap(([name, value]) =>
            [value ?? []].flat().map((one): [string, string] => [name, one]),
          ),
          body: body.length > 0 ? new Uint8Array(body) : null,
          signal,
        });
        const response = await service(request);
        const cookies = response.headers.getSetCookie();
        return {
          status: response.status,
          headers: endToEnd({
            ...Object.fromEntries(response.headers),
            ...(cookies.length > 0 && { 'set-cookie': cookies }),
          }),
          body: new Uint8Array(await response.arrayBuffer()),
        };
      },
      catch: (error) => error,
    });
