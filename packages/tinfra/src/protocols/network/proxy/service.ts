import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import type { Effect } from 'effect';
import type { Message, Reply } from '../wire';

/** How the proxy reaches a service: whole messages while faults are armed, streams otherwise. */
export interface Service {
  readonly forward: (message: Message) => Effect.Effect<Reply, unknown>;
  /** Carries one call in both directions as the bytes arrive, until both sides are done with it. */
  readonly stream: (
    incoming: IncomingMessage,
    outgoing: ServerResponse,
  ) => Effect.Effect<void, unknown>;
}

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

export const hasBody = ({ headers }: IncomingMessage) =>
  headers['transfer-encoding'] !== undefined || Number(headers['content-length']) > 0;
