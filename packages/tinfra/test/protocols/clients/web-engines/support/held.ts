/** The conformance fixture's `hold`: replies that wait until they are released. */
export function heldReplies() {
  let waiting: (() => void)[] | undefined;
  return {
    hold: () => {
      const held: (() => void)[] = [];
      waiting = held;
      return () => {
        waiting = undefined;
        for (const reply of held) reply();
      };
    },
    /** Sends the reply to a request now, or keeps it while GET replies are held. */
    answer: (method: string | undefined, reply: () => void) => {
      if (waiting && method === 'GET') waiting.push(reply);
      else reply();
    },
  };
}
