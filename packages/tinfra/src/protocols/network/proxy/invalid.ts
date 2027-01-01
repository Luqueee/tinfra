import { TinfraError } from '../../../runtime/errors';

export const invalid = (message: string, cause?: unknown) =>
  new TinfraError('invalid_network', message, cause === undefined ? undefined : { cause });
