import * as processes from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { runAnalyzer } from '../../../../src/sources/go/helper/run-analyzer';

describe('a native Go analyzer executable', () => {
  it('fails at the Go and analysis limits together', async () => {
    const real = processes.execFile;
    let limit = 0;
    // The child's timer cannot be faked: record the limit and reach it a thousand times sooner.
    vi.spyOn(processes, 'execFile').mockImplementation((file, _args, options, done) => {
      limit = options?.timeout ?? 0;
      return real(
        file,
        ['-e', 'setInterval(() => {}, 1000)'],
        { timeout: limit / 1000 },
        (...result) => done?.(...result),
      );
    });
    try {
      await expect(
        runAnalyzer(
          'gin',
          { analyzer: process.execPath, root: '.', operations: [] },
          new AbortController().signal,
          (message, cause) => new Error(message, { cause }),
        ),
      ).rejects.toThrow(
        'Gin analyzer executable timed out: go list, which compiles the dependencies, and analyzing the sources together exceeded 330 seconds',
      );
      expect(limit).toBe(330_000);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
