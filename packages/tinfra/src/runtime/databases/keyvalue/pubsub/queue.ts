import { Deferred, Effect } from 'effect';
import type { ChannelMessage } from '../driver';
import { TinfraError } from '../../../errors';

/** Messages kept for a reader that is slower than the publisher; past it the read fails instead of growing without bound. */
const limit = 10_000;

/** How a subscription ended: its owner closed it, or something broke it. */
export type End = 'closed' | { readonly failure: unknown };

/** A message and when it arrived, by `performance.now()`. */
interface Entry {
  readonly message: ChannelMessage;
  readonly at: number;
}

/** The messages of one subscription that nobody has taken yet, and how it ended. */
export class Queue {
  private messages: Entry[] = [];
  private wake: (() => void) | undefined;
  end: End | undefined;
  /** Resolves once what was queued is thrown away, so a read in progress stops at once. */
  readonly dropped = Deferred.makeUnsafe<void>();

  /** Resolves when a message is waiting or the subscription has ended. Only one reader waits. */
  readonly arrival = Effect.callback<void>((resume) => {
    if (this.messages.length > 0 || this.end !== undefined) return resume(Effect.void);
    this.wake = () => {
      this.wake = undefined;
      resume(Effect.void);
    };
    return Effect.sync(() => {
      this.wake = undefined;
    });
  });

  /** Keeps a message for the reader; `false` when it was one too many and everything was dropped. */
  push(message: ChannelMessage): boolean {
    if (this.end !== undefined) return true;
    if (this.messages.length >= limit) {
      this.drop({
        failure: new TinfraError(
          'subscription_overflow',
          `The reader fell more than ${limit} messages behind`,
        ),
      });
      return false;
    }
    this.messages.push({ message, at: performance.now() });
    this.wake?.();
    return true;
  }

  /** Ends the subscription once what is already queued has been read. */
  fail(failure: unknown): void {
    this.end ??= { failure };
    this.wake?.();
  }

  /** Ends the subscription now and throws away what is queued. */
  drop(end: End): void {
    this.messages = [];
    this.end ??= end;
    Deferred.doneUnsafe(this.dropped, Effect.void);
    this.wake?.();
  }

  head(): Entry | undefined {
    return this.messages[0];
  }

  take(): void {
    this.messages.shift();
  }
}
