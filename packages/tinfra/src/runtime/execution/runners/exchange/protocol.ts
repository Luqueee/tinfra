import { Schema } from 'effect';

/** The one version this build speaks; another one is refused, never guessed at. */
export const version = 1;
export const routes = { acquire: '/v1/acquire', watch: '/v1/watch' };
export const maxBodyBytes = 64 * 1024;

const connection = Schema.Struct({
  version: Schema.Literal(version),
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
  run: Schema.String,
  // What goes into a header: anything else would fail inside `node:http`.
  token: Schema.String.check(Schema.isPattern(/^[\w-]+$/)),
});

const head = {
  version: Schema.Literal(version),
  run: Schema.String,
  request: Schema.String,
};

const request = Schema.Struct({ ...head, names: Schema.Array(Schema.String) });
// A watch asks for nothing: its answer is the failure of the run, and arrives when there is one.
const watch = Schema.Struct(head);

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
export const readWatch = Schema.decodeUnknownOption(Schema.fromJsonString(watch), strict);
export const readReply = Schema.decodeUnknownOption(Schema.fromJsonString(reply), strict);
