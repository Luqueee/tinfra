import { expect, it, vi } from 'vitest';
import { removeByApi, stopByApi } from '../../../../src/infrastructure/engines/engine-api';
import type { EngineApiContainer } from '../../../../src/infrastructure/engines/engine-api';

const refused = (statusCode: number) => Object.assign(new Error('refused'), { statusCode });

function container(calls: Partial<EngineApiContainer>): EngineApiContainer {
  return {
    stop: async () => {},
    remove: async () => {},
    inspect: async () => ({}),
    ...calls,
  };
}

it.each([304, 404])('takes a stop answered with %s as done', async (status) => {
  const stopped = container({ stop: () => Promise.reject(refused(status)) });
  await expect(stopByApi(stopped, 1, new AbortController().signal)).resolves.toBeUndefined();
});

it('waits for a removal under way until the container is gone', async () => {
  const inspect = vi
    .fn<EngineApiContainer['inspect']>()
    .mockResolvedValueOnce({})
    .mockRejectedValue(refused(404));
  await removeByApi(container({ remove: () => Promise.reject(refused(409)), inspect }));
  expect(inspect).toHaveBeenCalledTimes(2);
});

it('reports any other refusal to remove', async () => {
  const failure = refused(500);
  await expect(removeByApi(container({ remove: () => Promise.reject(failure) }))).rejects.toBe(
    failure,
  );
});
