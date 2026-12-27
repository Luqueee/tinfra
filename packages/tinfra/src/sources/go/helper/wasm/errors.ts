import { Data } from 'effect';

/** A failure of the WebAssembly analyzer; `message` is what the native analyzer would report. */
export class GoWasmError extends Data.TaggedError('GoWasmError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export const title = (framework: string) =>
  `${framework.charAt(0).toUpperCase()}${framework.slice(1)}`;
