import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

// `expect.used` receives the outputs of the resource and answers whether it was used.
export const stack = tinfra.bind('sim', external({ url: 'http://sim' }), {
  expect: {
    used: async ({ url }) => (await fetch(`${url}/requests`)).ok,
    reason: 'the client never reached the simulator',
    timeoutMs: 5000,
  },
});
export const started: Promise<AsyncDisposable> = stack.start({ needs: ['sim'] });
// @ts-expect-error -- `used` must answer with a boolean
tinfra.bind('bad', external({ url: 'u' }), { expect: { used: () => 'yes' } });
// @ts-expect-error -- `timeoutMs` must be a number
tinfra.bind('slow', external({ url: 'u' }), { expect: { used: () => true, timeoutMs: '5s' } });
