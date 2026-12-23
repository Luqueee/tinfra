import type { CallContext } from 'tinfra';

export const context: CallContext = {
  metadata: {},
  signal: new AbortController().signal,
};
