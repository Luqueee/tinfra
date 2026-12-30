import type { CallContext } from 'tinfra/protocols';

export const context: CallContext = {
  metadata: {},
  signal: new AbortController().signal,
};
