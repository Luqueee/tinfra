import { expect, it } from 'vitest';
import { main } from '../../src/commands/main';

it('rejects invalid create arguments before creating anything', async () => {
  for (const args of [['create'], ['create', 'other'], ['create', 'demo', 'extra']]) {
    await expect(main(args, new AbortController().signal)).rejects.toThrow('Usage: tinfra');
  }
});
