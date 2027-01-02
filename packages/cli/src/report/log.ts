import { createConsola, LogLevels } from 'consola';
import type { StartOptions } from 'tinfra';
import { mask } from './mask';

/**
 * How the `tinfra` command reports what it does: levels with icons and color on a terminal, plain
 * lines without one (or with `NO_COLOR`), success and info on standard output, warn and error on
 * standard error.
 *
 * @remarks The level is explicit because consola goes quiet under `NODE_ENV=test` by default, and
 * a command must not.
 */
export const log = createConsola({
  level: LogLevels.info,
  formatOptions: { date: false },
});

/** Shows what resources are doing while they start; the output of a step (a build's lines) only with `--verbose`. */
export const reportProgress: NonNullable<StartOptions['onProgress']> = ({ message, detail }) => {
  if (detail) log.debug(mask(message));
  else log.info(mask(message));
};
