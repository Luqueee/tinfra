import { Option, Schema } from 'effect';
import type { Readable } from 'node:stream';

export const protocolVersion = 1;

const maxMessageBytes = 64 * 1024;

const message = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal('ready'),
      protocol: Schema.optional(Schema.Unknown),
      outputs: Schema.Record(Schema.String, Schema.String),
    }),
    Schema.Struct({
      type: Schema.Literal('failed'),
      protocol: Schema.optional(Schema.Unknown),
      message: Schema.String,
    }),
  ]),
);

export type ChildMessage = typeof message.Type;

const decode = Schema.decodeUnknownOption(message, { onExcessProperty: 'error' });

/** The one message a child sends, and what makes it break the protocol, also afterwards. */
export interface Replies {
  readonly message: Promise<ChildMessage>;
  /** Rejects on a malformed, oversized or second message. */
  readonly violation: Promise<never>;
  /** The message, when one arrived. */
  received(): ChildMessage | undefined;
}

/** Reads the newline-delimited replies of a child; bytes are counted before anything is parsed. */
export function readReplies(stream: Readable): Replies {
  let buffered = Buffer.alloc(0);
  let first: ChildMessage | undefined;
  let broken = false;
  let deliver: ((value: ChildMessage) => void) | undefined;
  let fail: ((error: Error) => void) | undefined;
  const received = new Promise<ChildMessage>((resolve) => {
    deliver = resolve;
  });
  const violation = new Promise<never>((_resolve, reject) => {
    fail = reject;
  });
  violation.catch(() => {});
  const violate = (why: string) => {
    broken = true;
    buffered = Buffer.alloc(0);
    fail?.(new Error(`The process broke the component protocol: ${why}`));
  };
  stream.on('data', (chunk: Buffer) => {
    if (broken) return;
    if (first) return violate('it sent a second message');
    buffered = Buffer.concat([buffered, chunk]);
    const end = buffered.indexOf('\n');
    if ((end === -1 ? buffered.length : end) > maxMessageBytes)
      return violate('a message is larger than 64 KiB');
    if (end === -1) return;
    const parsed = Option.getOrUndefined(decode(buffered.toString('utf8', 0, end)));
    if (!parsed) return violate('a message is malformed');
    if (end + 1 < buffered.length) return violate('it sent a second message');
    first = parsed;
    deliver?.(parsed);
  });
  stream.on('error', () => {});
  return { message: received, violation, received: () => first };
}
