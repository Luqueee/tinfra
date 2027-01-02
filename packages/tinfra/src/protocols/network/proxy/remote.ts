import { Agent as HttpAgent, request as requestHttp } from 'node:http';
import type { ClientRequest, IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { Agent as HttpsAgent, request as requestHttps } from 'node:https';
import { relay } from './relay';
import { endToEnd, hasBody } from './service';
import type { Service } from './service';

type Open = (method: string, path: string, headers: IncomingHttpHeaders) => ClientRequest;

/**
 * Sends the bytes as they came, to a new connection: a reused one may already be closing. It is not
 * announced as the last one: a service that replies early would then close before the upload ends.
 */
function connector(address: string): Open {
  const { protocol, hostname, port, pathname } = new URL(address);
  const secure = protocol === 'https:';
  const send = secure ? requestHttps : requestHttp;
  const Agent = secure ? HttpsAgent : HttpAgent;
  const target = {
    protocol,
    hostname: hostname.replace(/^\[|\]$/g, ''),
    port,
  };
  return (method, path, headers) => {
    const agent = new Agent({ keepAlive: true });
    const options = { ...target, agent, method, path: pathname.replace(/\/$/, '') + path, headers };
    // Closed once both the reply and the upload are over.
    return send(options).once('close', () => agent.destroy());
  };
}

/** The headers of a call whose body is still to come: its framing and `expect` stay. */
function onward(open: Open, incoming: IncomingMessage): ClientRequest {
  const { method = 'GET', url = '/', headers } = incoming;
  const { expect, 'transfer-encoding': encoding } = headers;
  const upstream = open(method, url, {
    ...endToEnd(headers),
    ...(expect !== undefined && { expect }),
    ...(encoding !== undefined && { 'transfer-encoding': 'chunked' }),
  });
  // The service learns of the call now, however long the first byte of the body takes.
  if (hasBody(incoming)) upstream.flushHeaders();
  return upstream;
}

/** A service at an address. */
export function remote(address: string): Service {
  const open = connector(address);
  return {
    stream: (incoming, outgoing, tap) =>
      relay(() => onward(open, incoming), [incoming, outgoing], tap),
  };
}
