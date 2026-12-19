export function withCleanup<T>(
  run: () => Promise<T>,
  cleanup: (failed: boolean) => Promise<void>,
): Promise<T> {
  return run().then(
    async (result) => {
      await cleanup(false);
      return result;
    },
    async (error: unknown) => {
      await cleanup(true).catch((cleanupError: unknown) => {
        throw new AggregateError([error, cleanupError], 'Execution and cleanup failed');
      });
      throw error;
    },
  );
}
