import { Effect } from 'effect';
import type { Scope } from 'effect';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Subscription } from '../driver';
import type { KeyValueClient } from '../model';
import type { Opened } from '../commands';
import { attempt, refuse } from '../../relational/open';
import { openSubscription } from './subscription';
import { decoder } from './read';

const unsupported = () => refuse('This store does not support publish/subscribe');
const checkChannel = (channel: unknown) =>
  typeof channel === 'string' && channel.length > 0
    ? Effect.void
    : refuse('A channel must be a non-empty string');
const checkMessage = (message: unknown) =>
  typeof message === 'string' ? Effect.void : refuse('A message must be a string');
const checkPattern = (pattern: unknown) =>
  typeof pattern === 'string' ? Effect.void : refuse('A pattern must be a string');
const checkChannels = (channels: unknown) =>
  Array.isArray(channels) && channels.length > 0
    ? Effect.forEach(channels, checkChannel)
    : refuse('Subscribe to at least one channel');
const checkOptions = (options: { readonly json?: unknown } | undefined) => {
  if (options === undefined) return Effect.void;
  const schema = options.json;
  const standard =
    (typeof schema === 'object' || typeof schema === 'function') &&
    schema !== null &&
    '~standard' in schema;
  return standard ? Effect.void : refuse('json must be a Standard Schema');
};

/**
 * The publish/subscribe commands of the client over one connection; every argument is checked
 * before the driver, and a store without them fails with a message that says so.
 *
 * @param opened - The connection; its publish/subscribe commands are optional.
 * @param stopped - Aborted when the owner of the client cancels.
 * @param scope - Where subscriptions live, so disposing the client ends them.
 */
export function pubsubCommands(opened: Opened, stopped: AbortSignal, scope: Scope.Closeable) {
  const publish: KeyValueClient['publish'] = (channel, message) =>
    opened.run((connection) =>
      Effect.gen(function* () {
        yield* checkChannel(channel);
        yield* checkMessage(message);
        if (!connection.publish) return yield* unsupported();
        const send = connection.publish.bind(connection);
        return yield* attempt(() => send(channel, message));
      }),
    );
  const channels: KeyValueClient['channels'] = (pattern = '*') =>
    opened.run((connection) =>
      Effect.gen(function* () {
        yield* checkPattern(pattern);
        if (!connection.channels) return yield* unsupported();
        const list = connection.channels.bind(connection);
        return yield* attempt(() => list(pattern));
      }),
    );
  const subscribe = (
    names: readonly string[],
    options?: { readonly json?: StandardSchemaV1 },
  ): Promise<Subscription<unknown>> =>
    opened.run((connection) =>
      Effect.gen(function* () {
        yield* checkChannels(names);
        yield* checkOptions(options);
        if (!connection.subscribe) return yield* unsupported();
        const start = connection.subscribe.bind(connection);
        return yield* attempt(() =>
          openSubscription({
            start: (onMessage, onFailure) => start(names, onMessage, onFailure),
            decode: decoder(options?.json),
            stopped,
            parent: scope,
          }),
        );
      }),
    );
  return { publish, channels, subscribe };
}
