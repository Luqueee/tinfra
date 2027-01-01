import type { IncomingMessage } from 'node:http';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import type { FaultRequest } from '../faults/model';
import { pathOf } from '../faults/rule';

/** The most of a body that `when` can read. */
const LIMIT = 1024 * 1024;

export interface Copy {
  /** The whole upload, which keeps flowing while the copy is taken. */
  readonly body: Readable;
  /** When the body ended or passed the limit; `undefined` when the caller abandoned it. */
  readonly ready: Promise<FaultRequest | undefined>;
}

function decoded(bytes: Buffer, { headers }: IncomingMessage): unknown {
  if (bytes.length === 0) return undefined;
  if ((headers['content-encoding'] ?? 'identity') !== 'identity') {
    throw new TypeError('The body is compressed, so `when` cannot read it');
  }
  const text = bytes.toString('utf8');
  if (!/^[^;]*[/+]json\b/i.test(headers['content-type'] ?? '')) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** The request as `when` sees it. `bytes` is absent when the body passed the limit. */
export function requestOf(incoming: IncomingMessage, bytes?: Buffer): FaultRequest {
  const { method = 'GET', url = '/', headers } = incoming;
  const path = pathOf(url);
  return {
    method,
    path,
    query: new URLSearchParams(url.slice(path.length)),
    headers: { ...headers },
    get body() {
      if (bytes) return decoded(bytes, incoming);
      throw new RangeError('The body is larger than the 1 MiB that `when` can read');
    },
  };
}

export function copied(incoming: IncomingMessage): Copy {
  const chunks: Buffer[] = [];
  let size = 0;
  let decide: (request: FaultRequest | undefined) => void;
  const ready = new Promise<FaultRequest | undefined>((resolve) => (decide = resolve));
  const body = new Transform({
    // Room for the whole copy, so that a service that reads late cannot stop it from ending.
    writableHighWaterMark: LIMIT,
    readableHighWaterMark: 2 * LIMIT,
    transform(chunk: Buffer, _, done) {
      if (size <= LIMIT) {
        size += chunk.length;
        if (size <= LIMIT) chunks.push(chunk);
        else decide(requestOf(incoming));
      }
      done(null, chunk);
    },
    flush(done) {
      // Does nothing when the limit already decided.
      decide(requestOf(incoming, Buffer.concat(chunks)));
      done();
    },
  });
  const abandoned = () => {
    if (incoming.complete) return;
    decide(undefined);
    body.destroy(new Error('The caller abandoned the upload'));
  };
  body.on('error', () => {});
  incoming.once('error', abandoned).once('aborted', abandoned);
  const { socket } = incoming;
  socket.once('close', abandoned);
  // A connection carries many calls: none may leave its listener behind.
  incoming.once('end', () => socket.off('close', abandoned));
  incoming.pipe(body);
  return { body, ready };
}
