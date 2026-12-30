#!/usr/bin/env node
import { LogLevels } from 'consola';
import { ComponentError } from 'tinfra/project';
import { describeError, log } from '../report';
import { main } from './main';

const controller = new AbortController();
function interrupt(): void {
  controller.abort(new Error('Tinfra interrupted'));
}
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
const verbose = process.argv.includes('--verbose');
if (verbose) log.level = LogLevels.debug;
try {
  await main(
    process.argv.slice(2).filter((argument) => argument !== '--verbose'),
    controller.signal,
  );
} catch (error) {
  // Stacks only help whoever develops Tinfra or a plugin: they come with --verbose; the causes always show.
  log.error(verbose || !(error instanceof Error) ? error : describeError(error));
  if (error instanceof ComponentError) {
    for (const match of error.matches ?? []) log.info(`Match: ${match}`);
    log.info(`Hint: ${error.hint}`);
  }
  process.exitCode = controller.signal.aborted ? 130 : 1;
} finally {
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
}
