import type { Activation } from './faults/activation';

/** Who owns the network, and the fault that every call goes through. */
export class Wire {
  /** The fault that is armed. */
  fault: Activation | undefined;
  /** How many faults have owned the network. */
  activations = 0;
  #owned = false;

  /** One owner at a time. Answers what frees the network, or nothing when it is taken. */
  claim(): (() => void) | undefined {
    if (this.#owned) return undefined;
    this.#owned = true;
    this.activations += 1;
    return () => {
      this.#owned = false;
    };
  }

  /** A call that the proxy would not carry, as `service protocol`. */
  refuse(call: string): void {
    this.fault?.refused(call);
  }
}
