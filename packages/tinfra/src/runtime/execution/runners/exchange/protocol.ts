import { Schema } from 'effect';

/** The one version this build speaks; another one is refused, never guessed at. */
export const version = 1;
export const route = '/v1/acquire';
export const maxBodyBytes = 64 * 1024;

const connection = Schema.Struct({
  version: Schema.Literal(version),
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
  run: Schema.String,
  // What goes into a header: anything else would fail inside `node:http`.
  token: Schema.String.check(Schema.isPattern(/^[\w-]+$/)),
});

const request = Schema.Struct({
  version: Schema.Literal(version),
  run: Schema.String,
  request: Schema.String,
  names: Schema.Array(Schema.String),
});

const head = {
  version: Schema.Literal(version),
  run: Schema.String,
  request: Schema.String,
};

const reply = Schema.Union([
  Schema.Struct({
    ...head,
    outputs: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String)),
  }),
  Schema.Struct({
    ...head,
    error: Schema.Struct({ code: Schema.String, message: Schema.String }),
  }),
]);

const strict = { onExcessProperty: 'error' } as const;

/** Each returns an `Option`: what does not match exactly is not a message of this protocol. */
export const readConnection = Schema.decodeUnknownOption(Schema.fromJsonString(connection), strict);
export const readRequest = Schema.decodeUnknownOption(Schema.fromJsonString(request), strict);
export const readReply = Schema.decodeUnknownOption(Schema.fromJsonString(reply), strict);
