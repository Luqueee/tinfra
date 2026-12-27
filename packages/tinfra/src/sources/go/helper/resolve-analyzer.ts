import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';

/** Check an explicit analyzer executable; sources without one use the packaged analyzer. */
export function resolveGoAnalyzer(analyzer?: string): string {
  if (analyzer === undefined)
    throw new Error(
      'The Go analyzer packaged with tinfra is WebAssembly, so there is no executable to resolve; omit source.analyzer to use it, or pass the absolute path of one you built',
    );
  if (!isAbsolute(analyzer)) throw new Error('Analyzer must be an absolute path');
  try {
    accessSync(analyzer, constants.X_OK);
    if (!statSync(analyzer).isFile()) throw new Error('Not a file');
  } catch (cause) {
    throw new Error(
      `Go analyzer at ${analyzer} is missing or not executable; build it, or omit source.analyzer to use the analyzer packaged with tinfra`,
      { cause },
    );
  }
  return analyzer;
}
